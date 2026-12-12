"""Local-only, cue-preserving translation providers and versioned context cache."""

import hashlib
import ctypes
from ctypes import wintypes
import json
import logging
import os
import re
import sqlite3
import unicodedata
from abc import ABC, abstractmethod
from contextlib import contextmanager
from pathlib import Path

import requests

MODEL = "nassav-hymt3:1.8b-q4"
LARGE_MODEL = "nassav-hymt3:7b-q4"
ENDPOINT = "http://127.0.0.1:11434"
PROMPT_VERSION = "nassav-context-cue-v4"
INFERENCE_OPTIONS = {
    "temperature": 0,
    "num_ctx": 4096,
    "num_predict": 512,
    "num_thread": 8,
}
REPEAT_RECOVERY_PROMPT = (
    "\n[Output Requirement]\n"
    "For continuous nonverbal vocalizations, use a brief natural equivalent in the target language. "
    "Preserve all spoken words and emotional tone. Do not spell out or expand repeated sounds. "
    "Output only the translation."
)


class TranslationRepeatLimitError(ValueError):
    """The model explicitly aborted a repeating token stream; never accept it."""


def checked_translation(text):
    if (
        not isinstance(text, str)
        or not text.strip()
        or len(text) > 4096
        or re.search(r"\d{2}:\d{2}:\d{2}|```|<\||<｜hy_", text)
        or any(unicodedata.category(c) == "Cc" and c not in "\n\r\t" for c in text)
    ):
        raise ValueError("本機模型傳回無效字幕")
    return text


def model_identity(model_name=MODEL):
    with requests.Session() as session:
        session.trust_env = False
        response = session.get(f"{ENDPOINT}/api/tags", timeout=5)
    response.raise_for_status()
    for model in response.json().get("models", []):
        if model.get("name") == model_name and model.get("digest"):
            return model["digest"]
    raise ValueError("Hy-MT3 模型尚未安裝，請先設定本機 Ollama")


class TranslationProvider(ABC):
    @abstractmethod
    def translate(self, texts, source, target, progress, cancelled):
        """Return exactly one translation per original cue, in original order."""

    @abstractmethod
    def report(self):
        """Distinguish validated cache reuse from new inference attempts."""


class OllamaTranslationProvider(TranslationProvider):
    def __init__(
        self,
        data,
        *,
        context=True,
        identity=None,
        session=None,
        model=MODEL,
        refine=False,
        endpoint=ENDPOINT,
    ):
        self.context = context
        self.model = model
        self.refine = refine
        self.endpoint = endpoint
        self.identity = identity or model_identity(model)
        self.session = session or requests.Session()
        self.session.trust_env = False
        self.cache_path = Path(data) / "context-translations.sqlite3"
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        self._connection = None
        self.journal_mode = None
        self.stats = {
            key: 0
            for key in (
                "final_hits",
                "final_misses",
                "draft_hits",
                "draft_requests",
                "refine_hits",
                "refine_requests",
                "refine_rejected",
                "invalid_cache_rows",
                "http_requests",
                "http_completed",
                "repeat_retries",
                "repeat_recovery_hits",
            )
        }

    @contextmanager
    def cache(self):
        if self._connection is not None:
            yield self._connection
            return
        cache = sqlite3.connect(self.cache_path, timeout=30)
        self._connection = cache
        try:
            if os.name == "nt":
                drive_type = ctypes.WinDLL("kernel32").GetDriveTypeW
                drive_type.argtypes = [wintypes.LPCWSTR]
                drive_type.restype = wintypes.UINT
                if drive_type(self.cache_path.resolve().anchor) == 3:
                    try:
                        cache.execute("PRAGMA journal_mode=WAL")
                    except sqlite3.OperationalError:
                        logging.getLogger(__name__).warning(
                            "Translation cache retains its existing journal mode"
                        )
            cache.execute("PRAGMA synchronous=FULL")
            self.journal_mode = cache.execute("PRAGMA journal_mode").fetchone()[0]
            with cache:
                cache.execute(
                    "CREATE TABLE IF NOT EXISTS translations (key TEXT PRIMARY KEY, text TEXT NOT NULL)"
                )
                yield cache
        finally:
            self._connection = None
            cache.close()

    def report(self):
        return dict(self.stats, journal_mode=self.journal_mode)

    def cached_text(self, cache, key):
        row = cache.execute(
            "SELECT text FROM translations WHERE key=?", (key,)
        ).fetchone()
        if row:
            try:
                return checked_translation(row[0])
            except ValueError:
                cache.execute("DELETE FROM translations WHERE key=?", (key,))
                cache.commit()
                self.stats["invalid_cache_rows"] += 1
        return None

    def stage_result(self, phase, prompt, text, neighbors, target, cancelled):
        # Same database/table; namespaced identities leave legacy final rows readable.
        prompts = [prompt, prompt + REPEAT_RECOVERY_PROMPT]
        if re.fullmatch(r"[あぁアァ]{8,}", text.strip()) and prompt.endswith(text):
            # A sustained open-vowel sound has no lexical words to abbreviate.
            # Keep the original text/context in cache identity and native evidence;
            # give the failed model a compact representation of the same sound.
            prompts.append(
                prompt[: -len(text)]
                + "あー"
                + REPEAT_RECOVERY_PROMPT
                + "\nThe source is one continuous open-vowel vocalization. "
                "Express it briefly as one natural interjection, preserving its tone."
            )
        # Old recovery prompts remain readable, but new recovery uses a focused
        # target-language instruction, not another suffix on the failed prompt.
        prompts.append(self._repeat_prompt(phase, prompt, text, neighbors, target))
        keys = [
            phase
            + "-v1:"
            + hashlib.sha256(
                json.dumps(
                    [
                        self.cache_key(text, neighbors, "ja", target),
                        INFERENCE_OPTIONS,
                        value,
                    ],
                    ensure_ascii=False,
                ).encode()
            ).hexdigest()
            for value in prompts
        ]
        with self.cache() as cache:
            for index, key in enumerate(keys):
                result = self.cached_text(cache, key)
                if result is not None:
                    if cancelled():
                        raise InterruptedError("字幕翻譯已取消")
                    self.stats[phase + "_hits"] += 1
                    self.stats["repeat_recovery_hits"] += int(index > 0)
                    return result
        key = keys[0]
        try:
            result = checked_translation(self.request(prompt, cancelled))
        except TranslationRepeatLimitError:
            if cancelled():
                raise InterruptedError("字幕翻譯已取消")
            self.stats["repeat_retries"] += 1
            # A different prompt has a distinct stage identity. The aborted
            # stream is discarded, and an interrupted review can reuse this draft.
            try:
                result = checked_translation(self.request(prompts[-1], cancelled))
            except TranslationRepeatLimitError:
                self._record_repeat_failure(
                    phase, text, neighbors, target, prompts[0], prompts[-1], keys[-1]
                )
                raise
            key = keys[-1]
        self.stats[phase + "_requests"] += 1
        with self.cache() as cache:
            cache.execute(
                "INSERT OR REPLACE INTO translations VALUES (?, ?)", (key, result)
            )
            cache.commit()
        return result

    def _repeat_prompt(self, phase, prompt, text, neighbors, target):
        source = "あー" if re.fullmatch(r"[あぁアァ]{8,}", text.strip()) else text
        draft = prompt.partition("[Draft]\n")[2].partition("\n[Source Text]\n")[0]
        if target == "zh-TW":
            instruction = "將日文字幕忠實翻譯成繁體中文。只輸出一份完整譯文，不加說明，不反覆重述。"
            context = "\n背景僅供理解，不得翻譯背景或添加情節：\n"
            review = "\n檢查並修正此初稿（保留忠實內容）：\n"
            label = "\n只翻譯以下日文：\n"
        else:
            instruction = (
                "Translate this Japanese subtitle faithfully into English. "
                "Output one complete translation only, without explanations or repeated restatements."
            )
            context = (
                "\nContext for understanding only; do not translate it or add events:\n"
            )
            review = "\nCheck and correct this draft, retaining faithful content:\n"
            label = "\nTranslate only this Japanese source:\n"
        return (
            instruction
            + context
            + "\n".join(neighbors)
            + (review + (draft or prompt) if phase == "refine" else "")
            + label
            + source
        )

    def _record_repeat_failure(
        self, phase, text, neighbors, target, prompt, retry, key
    ):
        # Private diagnostic only. Never replace the model error with an I/O error.
        try:
            folder = self.cache_path.parent / "translation-errors"
            folder.mkdir(exist_ok=True)
            (folder / (key.replace(":", "-") + ".json")).write_text(
                json.dumps(
                    {
                        "phase": phase,
                        "text": text,
                        "neighbors": neighbors,
                        "target": target,
                        "model": self.model,
                        "identity": self.identity,
                        "prompt": prompt,
                        "recovery_prompt": retry,
                        "error": "prediction aborted, token repeat limit reached",
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
        except OSError:
            logging.getLogger(__name__).warning(
                "Translation failure diagnostic unavailable"
            )

    def cache_key(self, text, neighbors, source, target):
        value = [
            self.model,
            self.refine,
            self.identity,
            PROMPT_VERSION,
            self.context,
            source,
            target,
            text,
            neighbors,
        ]
        return hashlib.sha256(
            json.dumps(value, ensure_ascii=False).encode("utf-8")
        ).hexdigest()

    def translate(self, texts, source, target, progress, cancelled):
        if source != "ja" or target not in ("en", "zh-TW"):
            raise ValueError("本機翻譯僅接受日文至英文或繁中")
        output = []
        with self.cache() as cache:
            for index, text in enumerate(texts):
                if cancelled():
                    raise InterruptedError("字幕翻譯已取消")
                neighbors = (
                    [
                        texts[position]
                        for position in range(
                            max(0, index - 2), min(len(texts), index + 3)
                        )
                        if position != index
                    ]
                    if self.context
                    else []
                )
                key = self.cache_key(text, neighbors, source, target)
                row = self.cached_text(cache, key)
                if row is not None:
                    self.stats["final_hits"] += 1
                    translated = row
                else:
                    self.stats["final_misses"] += 1
                    translated = checked_translation(
                        self.translate_one(text, neighbors, target, cancelled)
                    )
                    cache.execute(
                        "INSERT OR REPLACE INTO translations VALUES (?, ?)",
                        (key, translated),
                    )
                    cache.commit()
                output.append(translated)
                progress(int((index + 1) * 100 / len(texts)))
        return output

    def translate_one(self, text, neighbors, target, cancelled):
        language = "Traditional Chinese (Taiwan)" if target == "zh-TW" else "English"
        prompt = (
            "[Background Information]\n" + "\n".join(neighbors) + "\n"
            f"Please translate ONLY the following Source Text into {language}, taking the background into consideration. "
            "Do not translate the background. Output only the translated result without explanation, numbering or added content.\n"
            "Use concise subtitle wording while preserving every meaning in the Source Text. Do not borrow dialogue from neighbouring segments.\n"
            f"[Source Text]\n{text}"
        )
        translated = self.stage_result(
            "draft", prompt, text, neighbors, target, cancelled
        )
        if self.refine:
            review = (
                f"Translate the Japanese Source Text into {language}. Check the draft only against the Source Text. "
                "Correct mistranslations or omissions; do not add anything absent from the source. "
                "If the draft is faithful, return it unchanged. Output ONLY the final translation.\n"
                f"[Draft]\n{translated}\n[Source Text]\n{text}"
            )
            corrected = self.stage_result(
                "refine", review, text, neighbors, target, cancelled
            )
            if len(corrected) <= max(100, len(translated) * 3):
                translated = corrected
            else:
                self.stats["refine_rejected"] += 1
        return translated

    def request(self, prompt, cancelled):
        if cancelled():
            raise InterruptedError("字幕翻譯已取消")
        self.stats["http_requests"] += 1
        chunks = []
        with self.session.post(
            f"{self.endpoint}/api/chat",
            json={
                "model": self.model,
                "stream": True,
                "messages": [{"role": "user", "content": prompt}],
                "options": dict(INFERENCE_OPTIONS),
                "keep_alive": "1m",
            },
            stream=True,
            timeout=(5, 120),
        ) as response:
            response.raise_for_status()
            complete = False
            for line in response.iter_lines():
                if cancelled():
                    raise InterruptedError("字幕翻譯已取消")
                if not line:
                    continue
                event = json.loads(line)
                if event.get("error"):
                    if (
                        event["error"]
                        == "prediction aborted, token repeat limit reached"
                    ):
                        raise TranslationRepeatLimitError(
                            "本機翻譯模型重複輸出而中止，已保留完成的翻譯階段，可重試此任務"
                        )
                    raise ValueError("本機模型推論失敗")
                chunks.append(event.get("message", {}).get("content", ""))
                if sum(map(len, chunks)) > 4096:
                    raise ValueError("翻譯輸出超過限制")
                if event.get("done"):
                    if event.get("done_reason") == "length":
                        raise ValueError("翻譯輸出遭截斷")
                    complete = True
            translated = " ".join("".join(chunks).strip().splitlines()).strip()
            if (
                not complete
                or not translated
                or re.search(r"\d{2}:\d{2}:\d{2}|```|<\||<｜hy_", translated)
            ):
                raise ValueError("本機模型傳回無效字幕")
            translated = checked_translation(translated)
            self.stats["http_completed"] += 1
            return translated


def install_translation(engine, settings, data, context, model=MODEL, refine=False):
    provider = OllamaTranslationProvider(
        data, context=context, model=model, refine=refine
    )
    engine._nassav_translation_provider = provider
    profile = settings.TranslationSettings(
        provider="openai-compatible", base_url=ENDPOINT + "/v1", model=model
    )
    setattr(settings, "get_translation_settings", lambda: profile)
    signature = getattr(engine, "_translation_signature")
    setattr(
        engine,
        "_translation_signature",
        lambda value: hashlib.sha256(
            (
                signature(value)
                + provider.identity
                + PROMPT_VERSION
                + str(context)
                + str(refine)
            ).encode()
        ).hexdigest(),
    )

    def translate(
        texts, source, target, stage, progress_callback=None, cancel_check=None
    ):
        return provider.translate(
            texts,
            source,
            target,
            lambda percent: (
                progress_callback(stage, percent) if progress_callback else None
            ),
            cancel_check or (lambda: False),
        )

    setattr(engine, "translate_cues", translate)

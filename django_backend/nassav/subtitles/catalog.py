"""Whitelisted local model downloads; no client-provided URLs or executables."""

from .advanced import LARGE_NAME, LARGE_SHA256, LARGE_SIZE

MODELS = {
    "auto": {"label": "ReazonSpeech 自動", "kind": "asr"},
    "fast": {"label": "Whisper base", "kind": "asr"},
    "balanced": {"label": "Whisper small", "kind": "asr"},
    "quality": {"label": "Whisper turbo", "kind": "asr"},
    "extreme": {
        "label": "Whisper large-v3",
        "kind": "asr",
        "filename": LARGE_NAME,
        "sha256": LARGE_SHA256,
        "bytes": LARGE_SIZE,
    },
    "hy-mt3": {
        "label": "Hy-MT3 1.8B Q4",
        "kind": "translation",
        "alias": "nassav-hymt3:1.8b-q4",
        "source": "hf.co/tencent/Hy-MT3-1.8B-GGUF:Q4_K_M",
    },
    "hy-mt3-7b": {
        "label": "Hy-MT3 7B Q4",
        "kind": "translation",
        "alias": "nassav-hymt3:7b-q4",
        "source": "hf.co/tencent/Hy-MT3-7B-GGUF:Q4_K_M",
    },
}
CHAT_TEMPLATE = '<｜hy_begin▁of▁sentence｜>{{ range .Messages }}{{ if eq .Role "system" }}{{ .Content }}<｜hy_place▁holder▁no▁3｜>{{ else if eq .Role "user" }}<｜hy_User｜>{{ .Content }}{{ else if eq .Role "assistant" }}<｜hy_Assistant｜>{{ .Content }}<｜hy_place▁holder▁no▁2｜>{{ end }}{{ end }}<｜hy_Assistant｜>'
CHAT_TEMPLATE_7B = '{{ range .Messages }}{{ if eq .Role "user" }}<|startoftext|>{{ .Content }}<|extra_0|>{{ else if eq .Role "assistant" }}{{ .Content }}<|eos|>{{ else if eq .Role "system" }}<|startoftext|>{{ .Content }}<|extra_4|>{{ end }}{{ end }}'


def prepare_model(engine, key, progress, cancelled):
    from .translation import ENDPOINT

    model = MODELS[key]
    if model["kind"] == "asr":
        with engine._recognition_profile_scope(engine.RECOGNITION_PROFILES[key]):
            engine._prepare_runtime(progress, cancelled)
        return
    import requests

    with requests.Session() as session:
        session.trust_env = False
        with session.post(
            ENDPOINT + "/api/pull",
            json={"model": model["source"], "stream": True},
            stream=True,
            timeout=(5, 30),
        ) as response:
            response.raise_for_status()
            import json

            completed = False
            for line in response.iter_lines():
                if cancelled():
                    raise engine.SubtitleCancelled()
                if not line:
                    continue
                event = json.loads(line)
                if event.get("error"):
                    raise RuntimeError("官方模型下載或校驗失敗")
                total = event.get("total") or 0
                progress(
                    "translation_model",
                    int(event.get("completed", 0) * 100 / total) if total else None,
                )
                if event.get("status") == "success":
                    completed = True
            if not completed:
                raise RuntimeError("模型下載未完成")
        if cancelled():
            raise engine.SubtitleCancelled()
        response = session.post(
            ENDPOINT + "/api/create",
            json={
                "model": model["alias"],
                "from": model["source"],
                "template": CHAT_TEMPLATE_7B if key == "hy-mt3-7b" else CHAT_TEMPLATE,
                "parameters": {
                    "stop": ["<|eos|>"]
                    if key == "hy-mt3-7b"
                    else ["<｜hy_place▁holder▁no▁2｜>", "<｜hy_place▁holder▁no▁8｜>"]
                },
                "stream": False,
            },
            timeout=(5, 120),
        )
        response.raise_for_status()
        if response.json().get("status") != "success":
            raise RuntimeError("模型模板設定失敗")
    progress("translation_model", 100)

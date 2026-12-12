import pytest
from nassav.subtitles.entities import (
    SubtitleEntityRecognizer,
    load_entities,
    save_entities,
    validate_characters,
)


def test_candidates_are_evidence_backed_and_not_titles_or_places():
    result = SubtitleEntityRecognizer().candidates(
        "田中さんと美咲ちゃん。先生、あなた、東京、お兄ちゃん。"
    )
    assert result == ["田中", "美咲"]


def test_lexicon_stable_ids_colors_aliases_and_revision(tmp_path):
    chars = [
        {
            "id": "person-a",
            "name_ja": "田中",
            "name_en": "Tanaka",
            "aliases": ["田中先生"],
            "confirmed": True,
        }
    ]
    first = save_entities("video", tmp_path, chars, 0)
    second = save_entities("video", tmp_path, first["characters"], 1)
    assert first["characters"] == second["characters"]
    assert load_entities("video", tmp_path) == second
    with pytest.raises(ValueError, match="更新"):
        save_entities("video", tmp_path, chars, 0)
    assert load_entities("other-video", tmp_path)["characters"] == []


@pytest.mark.parametrize(
    "characters",
    [
        [{"name_ja": "x", "color": "red"}],
        [{"id": "../x", "name_ja": "田中"}],
        [{"name_ja": "田中\n先生"}],
    ],
)
def test_invalid_lexicon_rejected(characters):
    with pytest.raises(ValueError):
        validate_characters(characters)


def test_context_model_must_only_propose_names_present_in_source(tmp_path, monkeypatch):
    from types import SimpleNamespace
    from nassav.subtitles.entities import recognize_entities
    from nassav.subtitles import translation

    source = tmp_path / "video.ja.srt"
    source.write_text("source", encoding="utf-8")
    chinese = tmp_path / "video.zh.srt"
    chinese.write_text("chinese", encoding="utf-8")
    engine = SimpleNamespace(
        subtitle_paths=lambda video: {"ja": str(source), "zh-TW": str(chinese)},
        parse_srt=lambda text: [
            SimpleNamespace(
                timing="00:00:01,000 --> 00:00:03,000",
                text="田中さんは来ます。" if text == "source" else "塔納卡會來。",
            )
        ],
    )

    class Provider:
        def __init__(self, *a, **kw):
            pass

        def request(self, *a):
            if "Chinese spellings" in a[0]:
                return '["塔納卡", "不存在"]'
            if "Translate/transliterate" in a[0]:
                return '{"name_zh":"田中","name_en":"Tanaka"}'
            return '["田中","架空人物","東京"]'

    monkeypatch.setattr(translation, "model_identity", lambda *a: "digest")
    monkeypatch.setattr(translation, "OllamaTranslationProvider", Provider)
    recognize_entities(engine, "video", tmp_path, lambda *a: None, lambda: False)
    characters = load_entities("video", tmp_path)["characters"]
    assert [c["name_ja"] for c in characters] == ["田中"]
    assert not characters[0]["confirmed"]
    assert characters[0]["name_zh"] == "田中"
    assert characters[0]["name_en"] == "Tanaka"
    assert characters[0]["zh_aliases"] == ["塔納卡"]
    characters[0]["name_zh"] = "自訂譯名"
    characters[0]["name_en"] = ""
    save_entities("video", tmp_path, characters, 1)
    recognize_entities(engine, "video", tmp_path, lambda *a: None, lambda: False)
    updated = load_entities("video", tmp_path)["characters"][0]
    assert updated["name_zh"] == "自訂譯名"
    assert updated["name_en"] == "Tanaka"
    assert updated["id"] == characters[0]["id"]


def test_deletion_exclusion_is_per_video_atomic_and_legacy_safe(tmp_path):
    from nassav.subtitles.entities import entity_path
    import json

    characters = validate_characters(
        [
            {
                "id": "a",
                "name_ja": "田中",
                "name_zh": "田中",
                "name_en": "Tanaka",
                "aliases": ["田中さん"],
                "confirmed": True,
                "color": 4,
            },
            {"id": "b", "name_ja": "美咲", "color": 1},
        ]
    )
    first = save_entities("video", tmp_path, characters, 0)
    # Draft deletion does not touch the saved file.
    excluded = [
        {
            key: characters[0][key]
            for key in ("id", "name_ja", "name_zh", "name_en", "aliases")
        }
    ]
    assert len(load_entities("video", tmp_path)["characters"]) == 2
    result = save_entities(
        "video", tmp_path, [characters[1]], first["revision"], excluded
    )
    assert result["characters"] == [characters[1]]
    assert result["excluded"][0]["excluded_at"]
    assert result["excluded"][0]["source"] == "user-deletion"
    assert load_entities("other-video", tmp_path)["excluded"] == []
    legacy_save = save_entities(
        "video", tmp_path, result["characters"], result["revision"]
    )
    assert legacy_save["excluded"] == result["excluded"]
    before = entity_path("video", tmp_path).read_bytes()
    with pytest.raises(ValueError, match="更新"):
        save_entities("video", tmp_path, [], first["revision"], [])
    with pytest.raises(ValueError):
        save_entities(
            "video",
            tmp_path,
            [],
            legacy_save["revision"],
            [{"id": "bad", "name_ja": "x\ny"}],
        )
    assert entity_path("video", tmp_path).read_bytes() == before
    restored = save_entities(
        "video", tmp_path, result["characters"], legacy_save["revision"], []
    )
    assert restored["excluded"] == []
    # Version-1 lexicons without the additive field still load.
    path = entity_path("legacy", tmp_path)
    path.write_text(
        json.dumps({"version": 1, "revision": 0, "characters": []}), encoding="utf-8"
    )
    assert load_entities("legacy", tmp_path)["excluded"] == []


def test_recognition_respects_exact_exclusions_and_unblocking(tmp_path, monkeypatch):
    from types import SimpleNamespace
    from nassav.subtitles import translation
    from nassav.subtitles.entities import recognize_entities, entity_path

    source = tmp_path / "source.srt"
    source.write_text("original subtitle", encoding="utf-8")
    original = source.read_bytes()
    engine = SimpleNamespace(
        subtitle_paths=lambda video: {"ja": str(source)},
        parse_srt=lambda text: [
            SimpleNamespace(
                timing="00:00:01,000 --> 00:00:03,000", text="田中さんと田中山さん"
            )
        ],
    )

    class Provider:
        def __init__(self, *args, **kwargs):
            pass

        def request(self, prompt, *args):
            return (
                '{"name_zh":"譯名","name_en":"Name"}'
                if "Translate/transliterate" in prompt
                else '["田中", "田中山"]'
            )

    monkeypatch.setattr(translation, "model_identity", lambda *args: "test")
    monkeypatch.setattr(translation, "OllamaTranslationProvider", Provider)
    excluded = [{"id": "deleted", "name_ja": "田中", "aliases": []}]
    save_entities("video", tmp_path, [], 0, excluded)
    recognize_entities(engine, "video", tmp_path, lambda *args: None, lambda: False)
    book = load_entities("video", tmp_path)
    assert [person["name_ja"] for person in book["characters"]] == ["田中山"]
    assert book["excluded"]
    save_entities("video", tmp_path, book["characters"], book["revision"], [])
    recognize_entities(engine, "video", tmp_path, lambda *args: None, lambda: False)
    assert {
        person["name_ja"] for person in load_entities("video", tmp_path)["characters"]
    } == {"田中", "田中山"}
    assert source.read_bytes() == original
    assert entity_path("video", tmp_path).exists()


def test_failed_atomic_write_preserves_saved_lexicon(tmp_path, monkeypatch):
    from nassav.subtitles import entities

    entities.save_entities("video", tmp_path, [{"id": "a", "name_ja": "田中"}], 0)
    original = entities.entity_path("video", tmp_path).read_bytes()

    def fail(*args):
        raise OSError("disk error")

    monkeypatch.setattr(entities.os, "replace", fail)
    with pytest.raises(OSError, match="disk error"):
        entities.save_entities(
            "video", tmp_path, [], 1, [{"id": "a", "name_ja": "田中"}]
        )
    assert entities.entity_path("video", tmp_path).read_bytes() == original


def test_concurrent_saves_cannot_both_replace_same_revision(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    barrier = Barrier(2)

    def save(index):
        barrier.wait()
        try:
            save_entities("video", tmp_path, [{"id": str(index), "name_ja": "田中"}], 0)
            return True
        except ValueError:
            return False

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(save, [1, 2])) == [False, True]
    assert load_entities("video", tmp_path)["revision"] == 1

"""由胸圍與腰圍粗估罩杯。

下胸圍以腰圍加 3.8 公分代替。3.8 公分是 2014–2016 年日本女性體測
（纖消誌 Vol.61，2020）裡下胸圍與腰圍的平均差。
罩杯級距沿用華歌爾：上胸圍減下胸圍，每 2.5 公分一階。
"""

from __future__ import annotations

UNDERBUST_OVER_WAIST_CM = 3.8
_CUP_STEPS = (
    (7.5, "AA"),
    (10.0, "A"),
    (12.5, "B"),
    (15.0, "C"),
    (17.5, "D"),
    (20.0, "E"),
    (22.5, "F"),
    (25.0, "G"),
    (27.5, "H"),
    (30.0, "I"),
    (32.5, "J"),
    (35.0, "K"),
)


def estimate_cup_from_measurements(bust: object, waist: object) -> str:
    if not isinstance(bust, (str, int, float)) or not isinstance(
        waist, (str, int, float)
    ):
        return ""
    try:
        difference = float(bust) - (float(waist) + UNDERBUST_OVER_WAIST_CM)
    except (TypeError, ValueError):
        return ""
    if difference < 6.25:
        return ""
    cup = _CUP_STEPS[0][1]
    distance = float("inf")
    for center, name in _CUP_STEPS:
        gap = abs(difference - center)
        if gap < distance:
            cup = name
            distance = gap
    return cup

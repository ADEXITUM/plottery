"""Compare local copies of the three LibreCAD fonts linked in README.md."""
import argparse
from collections import Counter
from functools import cache
from math import atan, hypot
from pathlib import Path
import re


def glyph_reader(path):
    records = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        header = re.match(r"^\[([\da-fA-F]+)\]", line)
        if header:
            current = records[chr(int(header[1], 16))] = []
        else:
            current.append(line)

    @cache
    def glyph(char):
        strokes = []
        for item in records[char]:
            if item.startswith("C"):
                strokes.extend(glyph(chr(int(item[1:], 16))))
                continue
            vertices = []
            for vertex in item.split(";"):
                x, y, *bulge = vertex.split(",")
                vertices.append((float(x), float(y), float(bulge[0].removeprefix("A")) if bulge else 0))
            strokes.append(vertices)
        return strokes

    return glyph


def length(stroke):
    result = 0
    for (x0, y0, _), (x, y, bulge) in zip(stroke, stroke[1:]):
        chord = hypot(x - x0, y - y0)
        result += chord * (1 + bulge**2) * atan(abs(bulge)) / abs(bulge) if bulge else chord
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Directory containing the three .lff files")
    directory = parser.parse_args().directory
    passages = Path(__file__).resolve().parents[2] / "apps/vue/src/handwriting/runtime/passages.js"
    bank = passages.read_text(encoding="utf-8").split("ru:[", 1)[1].split("en:[", 1)[0]
    paragraphs = re.findall(r"^\s*'([^']+)',$", bank, re.M)
    assert len(paragraphs) == 12
    counts = Counter(ch for ch in " ".join(paragraphs) if not ch.isspace())
    alphabet = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя"
    for name in ["lc_opengost-ar", "lc_opengost-br", "cyrillic_ii"]:
        glyph = glyph_reader(directory / (name + ".lff"))
        assert all(glyph(ch) for ch in alphabet + alphabet.upper())
        heights = [y for stroke in glyph("Н") for _, y, _ in stroke]
        scale = 7 / (max(heights) - min(heights))
        touches = sum(count * len(glyph(ch)) for ch, count in counts.items())
        ink = sum(count * sum(map(length, glyph(ch))) for ch, count in counts.items()) * scale
        print(f"{name}: {touches} strokes, {ink / 1000:.2f} m")

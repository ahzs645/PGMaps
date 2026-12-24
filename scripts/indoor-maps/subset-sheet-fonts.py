"""Cut the open fonts of the overhead campus map (docs/indoor-maps.md, "To print") down to the letters it can need.

Usage: python3 subset-sheet-fonts.py FOLDER, with the fonts as their makers publish them:
  https://dotcolon.net/fonts/aileron/ (CC0)             Aileron-Black.otf, Aileron-LightItalic.otf
  https://ctan.org/tex-archive/fonts/tex-gyre/opentype  texgyreheros-bold.otf, texgyreheroscn-bold.otf,
                                                        texgyreheroscn-italic.otf
Needs fontTools. Writes src/pages/dev-indoor-maps/fonts/*.woff.
"""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

OUT = Path(__file__).parents[2] / "src/pages/dev-indoor-maps/fonts"
# Helvetica Neue's capitals are 0.714 of the type size.
CAPITALS = 0.714
FACES = {
    "black": "Aileron-Black.otf",
    "bold": "texgyreheros-bold.otf",
    "condensed-bold": "texgyreheroscn-bold.otf",
    "condensed-italic": "texgyreheroscn-italic.otf",
    "light-italic": "Aileron-LightItalic.otf",
}
LETTERS = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026]


def cut(source: Path, name: str) -> None:
    font = TTFont(source)
    options = subset.Options(layout_features=["kern"], hinting=False, desubroutinize=True, name_IDs=[])
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=LETTERS)
    cutter.subset(font)
    # Fewer units to the em makes the letters larger, so that every face has capitals of one height.
    height = font["CFF "].cff.topDictIndex[0].CharStrings["H"].calcBounds(font.getGlyphSet())[3]
    em = round(height / CAPITALS)
    font["head"].unitsPerEm = em
    font["CFF "].cff.topDictIndex[0].FontMatrix = [1 / em, 0, 0, 1 / em, 0, 0]
    # The licence of TeX Gyre asks that a changed font has another name.
    title = "Campus Sheet " + name.replace("-", " ").title()
    names = font["name"]
    names.names = []
    for key, value in {1: title, 2: "Regular", 4: title, 6: title.replace(" ", "")}.items():
        names.setName(value, key, 3, 1, 0x409)
    cff = font["CFF "].cff
    cff.fontNames = [title.replace(" ", "")]
    cff.topDictIndex[0].FullName = cff.topDictIndex[0].FamilyName = title
    font.flavor = "woff"
    target = OUT / f"{name}.woff"
    font.save(target)
    print(target.name, target.stat().st_size, "bytes, em", em)


for face, file in FACES.items():
    cut(Path(sys.argv[1]) / file, face)

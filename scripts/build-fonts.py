"""Make static font instances from the variable fonts in assets/fonts/variable/.

node-canvas (via Pango/fontconfig) usually renders only the default instance of a
variable font, so we pin the weight axis with fontTools' instancer and give each
static file its own family name. src/fonts.js registers them under exactly these names.

usage: python build-fonts.py <assets/fonts dir>
"""
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# (variable source, weight, output file, family name used in node-canvas)
INSTANCES = [
    ("Baloo2[wght].ttf", 600, "Baloo2-SemiBold.ttf", "JW Baloo2 SemiBold"),
    ("Baloo2[wght].ttf", 700, "Baloo2-Bold.ttf", "JW Baloo2 Bold"),
    ("Figtree[wght].ttf", 500, "Figtree-Medium.ttf", "JW Figtree Medium"),
]


def rename(font: TTFont, family: str) -> None:
    """Make the static file a plain 'Regular' member of its own family."""
    name = font["name"]
    ps = family.replace(" ", "") + "-Regular"
    for rec in list(name.names):
        if rec.nameID in (16, 17, 25):  # typographic family/subfamily, variations prefix
            name.removeNames(nameID=rec.nameID)
    name.setName(family, 1, 3, 1, 0x409)
    name.setName("Regular", 2, 3, 1, 0x409)
    name.setName(f"{family} Regular", 4, 3, 1, 0x409)
    name.setName(ps, 6, 3, 1, 0x409)
    name.setName(f"{ps};static instance", 3, 3, 1, 0x409)
    name.removeNames(platformID=1)  # drop legacy Mac names so nothing contradicts the above


def main(root: Path) -> None:
    for src, weight, out, family in INSTANCES:
        vf = TTFont(root / "variable" / src)
        static = instancer.instantiateVariableFont(vf, {"wght": weight}, static=True)
        rename(static, family)
        # Register as the normal-weight face of its own family: no synthetic bolding, no fallback.
        os2 = static["OS/2"]
        os2.usWeightClass = 400
        os2.fsSelection = (os2.fsSelection & ~0x21) | 0x40  # clear ITALIC/BOLD, set REGULAR
        static["head"].macStyle &= ~0x3
        static.save(root / out)
        print(f"{out}: {family} (wght {weight})")


if __name__ == "__main__":
    main(Path(sys.argv[1]))

"""Regenerate high-density in-game badges from the original platform artwork (requires Pillow)."""
from pathlib import Path
import re

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ("src/achv.js", "src/challenges.js", "src/ui/render-pane-challenges.js")
BADGE = re.compile(r"assets/(?:achievements|challenges)/[\w-]+-badge\.webp")


def main():
    targets = {ref for source in SOURCES for ref in BADGE.findall((ROOT / source).read_text(encoding="utf-8"))}
    for ref in sorted(targets):
        target = ROOT / ref
        original = target.with_name(target.name.removesuffix("-badge.webp") + ".png")
        with Image.open(original) as image:
            badge = image.convert("RGBA")
            badge.thumbnail((192, 192), Image.Resampling.LANCZOS)
            badge.save(target, "WEBP", quality=88, method=6)
    print(f"Generated {len(targets)} list badges")


if __name__ == "__main__":
    main()

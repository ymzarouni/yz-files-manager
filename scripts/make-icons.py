#!/usr/bin/env python3
"""Generate Windows .ico + PNG icon sizes from the transparent master logo.

Source: assets/yz-files-manager-logo.png (transparent outside the circle)
Outputs: assets/icon.ico (16/24/32/48/64/128/256), assets/icon-<size>.png,
         src/renderer/assets/yz-files-manager-logo.png (256, header/About)
Requires Pillow: pip install pillow
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "yz-files-manager-logo.png"
SIZES = [16, 24, 32, 48, 64, 128, 256]


def main() -> None:
    img = Image.open(SRC).convert("RGBA")
    # Trim fully transparent border so the disc fills the icon, keep square.
    bbox = img.getchannel("A").getbbox()
    if bbox:
        img = img.crop(bbox)
    side = max(img.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(img, ((side - img.width) // 2, (side - img.height) // 2))

    for size in SIZES:
        square.resize((size, size), Image.LANCZOS).save(
            ROOT / "assets" / f"icon-{size}.png")
    square.save(ROOT / "assets" / "icon.ico",
                sizes=[(s, s) for s in SIZES])
    renderer = ROOT / "src" / "renderer" / "assets"
    renderer.mkdir(parents=True, exist_ok=True)
    square.resize((256, 256), Image.LANCZOS).save(
        renderer / "yz-files-manager-logo.png")
    print("Wrote assets/icon.ico, assets/icon-*.png,",
          "src/renderer/assets/yz-files-manager-logo.png")


if __name__ == "__main__":
    main()

"""Draws the app icons and the document logo from the MIY Golf logo (../logo.jpg in the repository).
Needs Pillow.   Usage: python3 scripts/make-icons.py"""
import base64, io, os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
src = Image.open(os.path.join(ROOT, "..", "logo.jpg")).convert("RGB")
logo = src.crop(tuple(int(x * src.width / 900) for x in (35, 35, 865, 865)))  # without the outer white margin

def tile(size, margin=0.0, corner=0.0):
    """The logo on a white tile. margin and corner are parts of the width."""
    big, inner = size * 4, int(size * 4 * (1 - 2 * margin))
    t = Image.new("RGB", (big, big), "white")
    t.paste(logo.resize((inner, inner), Image.LANCZOS), ((big - inner) // 2,) * 2)
    t = t.resize((size, size), Image.LANCZOS)
    if corner:
        m = Image.new("L", (big, big), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, big - 1, big - 1), int(corner * big), fill=255)
        t = t.convert("RGBA")
        t.putalpha(m.resize((size, size), Image.LANCZOS))
    return t

out = os.path.join(ROOT, "public", "icons")
tile(192, 0.02, 0.22).save(f"{out}/icon-192.png", optimize=True)
tile(512, 0.02, 0.22).save(f"{out}/icon-512.png", optimize=True)
tile(512, 0.13).save(f"{out}/icon-maskable-512.png", optimize=True)  # phones cut this one to their own shape
tile(180, 0.05).save(f"{out}/apple-touch-icon.png", optimize=True)
tile(48, 0, 0.2).save(f"{out}/favicon-48.png", optimize=True)
tile(160, 0.07).save(f"{out}/logo.webp", quality=88, method=6)
b = io.BytesIO()
logo.resize((260, 260), Image.LANCZOS).save(b, "JPEG", quality=84, optimize=True)
with open(os.path.join(ROOT, "src", "lib", "logo-data.ts"), "w") as f:
    f.write("// The MIY Golf logo as a small JPEG, for documents of a business that has not uploaded its own. Made by scripts/make-icons.py\n"
            f'export const LOGO_JPEG =\n  "{base64.b64encode(b.getvalue()).decode()}";\n')

"""Makes the Student / Coach / Parent app icons: each academy's own icon plus a
coloured round badge with the role's letter. Run: python3 scripts/make-role-icons.py
Output: public/role-icons/<brand>/<role>-<icon-192|icon-512|maskable-512|apple-touch-icon>.png
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent / "public"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
ROLES = {  # letter, badge colour, letter colour
    "student": ("S", (47, 179, 107), (255, 255, 255)),
    "coach": ("C", (233, 168, 31), (10, 10, 11)),
    "parent": ("P", (59, 130, 246), (255, 255, 255)),
}
BRANDS = {"nusa": ROOT / "icons", "riise": ROOT / "brands" / "riise"}
FILES = {  # name -> (badge centre as share of size, badge radius as share of size)
    "icon-192": (0.74, 0.20),
    "icon-512": (0.74, 0.20),
    "apple-touch-icon": (0.74, 0.20),
    "maskable-512": (0.66, 0.17),  # inside the 80% safe zone, so phones can crop the corners
}

def badge(src: Path, role: str, centre: float, radius: float) -> Image.Image:
    letter, fill, ink = ROLES[role]
    scale = 4  # draw big, shrink for smooth edges
    img = Image.open(src).convert("RGBA")
    w = img.width
    big = img.resize((w * scale, w * scale), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    cx = cy = int(centre * w * scale)
    r = int(radius * w * scale)
    d.ellipse([cx - r - r // 9, cy - r - r // 9, cx + r + r // 9, cy + r + r // 9], fill=(10, 10, 11, 255))  # dark ring
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill + (255,))
    font = ImageFont.truetype(FONT, int(r * 1.25))
    d.text((cx, cy), letter, font=font, fill=ink + (255,), anchor="mm")
    return big.resize((w, w), Image.LANCZOS)

for brand, folder in BRANDS.items():
    out = ROOT / "role-icons" / brand
    out.mkdir(parents=True, exist_ok=True)
    for role in ROLES:
        for name, (centre, radius) in FILES.items():
            badge(folder / f"{name}.png", role, centre, radius).save(out / f"{role}-{name}.png", optimize=True)
print("done")

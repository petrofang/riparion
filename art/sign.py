"""Carves the wooden signs of the title and pause screens into src/ui/sign/: routed, painted, weathered and lit.

    python art/sign.py            (needs numpy and Pillow, and `npm install` for the typeface)

Each board is a height field (grain, checks, router grooves, bolts) lit from the upper left, at twice its size on screen.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/ui/sign"
FONT = ROOT / "node_modules/@fontsource/national-park/files/national-park-latin-{}-normal.woff2"
SS = 2  # supersampling, over the pixels written out

YELLOW = np.array([0.60, 0.42, 0.085])
CREAM = np.array([0.60, 0.575, 0.47])


def noise(w, h, cx, cy, seed):
    """Smooth noise, about -1 to 1, with cells of cx by cy pixels."""
    grid = np.random.default_rng(seed).uniform(-1, 1, (int(h / cy) + 4, int(w / cx) + 4)).astype(np.float32)
    gh, gw = grid.shape
    return np.asarray(Image.fromarray(grid).resize((w, h), Image.Resampling.BICUBIC, box=(1, 1, min(gw - 1, 1 + w / cx), min(gh - 1, 1 + h / cy))))


def blur(a, r):
    """Box blur three times over, which is near enough to a Gaussian."""
    n = max(1, int(r))
    for axis in (0, 1) * 3:
        pad = [(0, 0), (0, 0)]
        pad[axis] = (n + 1, n)
        c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
        a = (np.take(c, range(2 * n + 1, c.shape[axis]), axis) - np.take(c, range(0, c.shape[axis] - 2 * n - 1), axis)) / (2 * n + 1)
    return a.astype(np.float32)


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def inside(mask, reach):
    """Distance in from the edge of a mask, up to `reach` pixels."""
    img = Image.fromarray((np.pad(mask, 1) * 255).astype(np.uint8))
    d = np.asarray(img, np.float32) / 255
    for i in range(reach - 1):
        if i % 3 == 2:
            img = img.filter(ImageFilter.MinFilter(3))
        else:
            a = np.asarray(img)
            b = a.copy()
            b[1:] = np.minimum(b[1:], a[:-1])
            b[:-1] = np.minimum(b[:-1], a[1:])
            b[:, 1:] = np.minimum(b[:, 1:], a[:, :-1])
            b[:, :-1] = np.minimum(b[:, :-1], a[:, 1:])
            img = Image.fromarray(b)
        d = d + np.asarray(img, np.float32) / 255
    return d[1:-1, 1:-1]


def plank(w, h, seed, knots=1):
    """A flat-sawn board, grain along x: a slice through a log whose heart wanders, so its rings make cathedrals."""
    rnd = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    k = SS / 2
    heart = h * rnd.uniform(0.2, 0.8) + noise(w, h, 900 * k, 4000, seed + 1) * 50 * k
    depth = 62 * k + noise(w, h, 700 * k, 4000, seed + 2) * 58 * k + x * rnd.uniform(-0.03, 0.03)
    wobble = noise(w, h, 260 * k, 40 * k, seed + 3) * 7 * k + noise(w, h, 90 * k, 14 * k, seed + 4) * 1.8 * k
    r = np.hypot((y - heart) * 0.8, depth) + wobble
    core = np.zeros((h, w), np.float32)
    for _ in range(knots):
        kx, ky, size = rnd.uniform(0.12, 0.88) * w, rnd.uniform(0.25, 0.75) * h, rnd.uniform(7, 12) * k
        d = np.hypot((x - kx) / 1.35, y - ky)
        pull = np.exp(-((d / (size * 2.6)) ** 2))
        r = r * (1 - pull) + (d * 1.5 + r.mean() * 0.2) * pull
        core = np.maximum(core, smooth(size * 1.15, size * 0.75, d))
    phase = r / (10.5 * k) + noise(w, h, 500 * k, 60 * k, seed + 5) * 0.6
    ring = phase - np.floor(phase)
    late = smooth(0.35, 0.9, ring) * smooth(1.0, 0.94, ring)
    fibre = noise(w, h, 110 * k, 1.5 * k, seed + 6) * 0.6 + noise(w, h, 38 * k, 1.1 * k, seed + 7) * 0.4
    pores = smooth(0.45, 0.85, noise(w, h, 24 * k, 1.3 * k, seed + 8))
    tone = noise(w, h, 420 * k, 70 * k, seed + 9)

    height = late * 1.5 + fibre * 0.8 - pores * 0.9 + core * 1.2 + noise(w, h, 300 * k, 90 * k, seed + 10) * 1.4
    checks = np.zeros((h, w), np.float32)
    for _ in range(4):
        left, length, cy = rnd.random() < 0.5, rnd.uniform(0.06, 0.2) * w, rnd.uniform(0.15, 0.85) * h
        along = (x if left else w - x) / length
        path = cy + noise(w, h, 120 * k, 4000, int(rnd.integers(1e6))) * 5 * k
        width = np.clip(1 - along, 0, 1) * 2.1 * k
        checks = np.maximum(checks, np.clip(width - np.abs(y - path) + 0.5, 0, 1) * (along < 1))
    height -= checks * 7

    t = np.clip(0.52 + fibre * 0.22 + tone * 0.24 - late * 0.4, 0, 1)[..., None]
    colour = np.array([0.155, 0.08, 0.04]) * (1 - t) + np.array([0.43, 0.25, 0.135]) * t
    colour = colour * (1 + rnd.uniform(-0.1, 0.1))
    grey = np.clip(smooth(0.1, 0.9, noise(w, h, 340 * k, 46 * k, seed + 11)) * 0.34 + fibre * 0.08, 0, 0.5)[..., None]
    colour = colour * (1 - grey) + np.array([0.37, 0.315, 0.25]) * (0.65 + t * 0.6) * grey
    colour = colour * (1 - core[..., None] * 0.5) * (1 - pores[..., None] * 0.25) * (1 - checks[..., None] * 0.75)
    return height.astype(np.float32), colour.astype(np.float32)


def stack(w, h, rows, seed, knots=(1, 0, 1, 1)):
    """Boards edge to edge, each its own piece of wood."""
    edges = np.linspace(0, h, rows + 1).astype(int)
    parts = [plank(w, b - a, seed + i * 100, knots[i % len(knots)]) for i, (a, b) in enumerate(zip(edges, edges[1:]))]
    height, colour = np.vstack([p[0] for p in parts]), np.vstack([p[1] for p in parts])
    y = np.arange(h)[:, None]
    for e in edges[1:-1]:
        gap = np.exp(-(((y - e) / (1.9 * SS)) ** 2))
        height = height - gap * 9
        colour = colour * (1 - 0.72 * np.exp(-(((y - e) / (1.1 * SS)) ** 2)))[..., None]
    return height, colour


def rout(height, colour, mask, paint, seed, bit=9, deep=12):
    """Cuts a shape with a round-nosed router bit, then paints the cut. Years of weather have taken some of the paint."""
    h, w = mask.shape
    bit, deep = int(bit * SS), deep * SS
    t = np.clip(inside(mask, bit) / bit, 0, 1)
    cut = blur(np.sqrt(np.clip(1 - (1 - t) ** 2, 0, 1)), 1)
    worn = noise(w, h, 9 * SS, 3 * SS, seed) * 0.6 + noise(w, h, 60 * SS, 26 * SS, seed + 1) * 0.55 + noise(w, h, 30 * SS, 1.2 * SS, seed + 2) * 0.35
    keep = mask * (1 - 0.72 * smooth(0.62, 0.9, worn)) * (0.9 + 0.1 * smooth(0, 0.3, t))
    shade = 1 + noise(w, h, 26 * SS, 2 * SS, seed + 3) * 0.07 + noise(w, h, 80 * SS, 40 * SS, seed + 4) * 0.07
    colour = colour * (1 - keep[..., None]) + paint * shade[..., None] * keep[..., None]
    return height * (1 - mask * 0.55) - cut * deep, colour


def bolt(height, colour, cx, cy, r):
    """A galvanised carriage bolt with a little rust running from it."""
    h, w = height.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.hypot(x - cx, y - cy) / r
    on = smooth(1.04, 0.96, d)
    run = np.exp(-(((x - cx) / (r * 0.5)) ** 2)) * smooth(0, r, y - cy) * np.exp(-np.clip(y - cy, 0, None) / (r * 3.2)) * 0.5
    seat = np.exp(-((np.clip(d - 1, 0, None) / 0.28) ** 2)) * (1 - on)
    colour = colour * (1 - run[..., None]) + np.array([0.26, 0.11, 0.045]) * run[..., None]
    colour = colour * (1 - 0.6 * seat[..., None])
    steel = np.array([0.36, 0.35, 0.33]) * (1 + noise(w, h, 5 * SS, 5 * SS, 5) * 0.22)[..., None]
    dome = np.sqrt(np.clip(1.12 - d * d, 0, None)) * r * 0.55
    return height * (1 - on) + dome * on, colour * (1 - on[..., None]) + steel * on[..., None]


def lichen(colour, seed, much):
    h, w = colour.shape[:2]
    n = noise(w, h, 34 * SS, 26 * SS, seed) * 0.6 + noise(w, h, 7 * SS, 6 * SS, seed + 1) * 0.45 + noise(w, h, 2.5 * SS, 2.5 * SS, seed + 2) * 0.3
    spot = (smooth(0.0, 0.25, n + much - 0.9) * 0.42)[..., None]
    return colour * (1 - spot) + np.array([0.43, 0.47, 0.33]) * spot


def light(height, colour, mask, rim=5):
    """Lights the relief from the upper left, with cast shadows in the cuts, and cuts the board out."""
    h, w = mask.shape
    edge = np.clip(inside(mask, rim * SS) / (rim * SS), 0, 1)
    height = height - (1 - np.sqrt(np.clip(1 - (1 - edge) ** 2, 0, 1))) * rim * SS
    gy, gx = np.gradient(height)
    n = np.dstack([-gx * 0.62, -gy * 0.62, np.ones_like(gx)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    sun = np.array([-0.46, -0.62, 0.64])
    sun /= np.linalg.norm(sun)
    shadow = np.zeros_like(height)
    for i in range(1, 11):
        s = i * 1.5 * SS
        oy, ox = int(round(s * 0.8)), int(round(s * 0.6))
        caster = np.pad(height, ((oy, 0), (ox, 0)), mode="edge")[:h, :w]
        shadow = np.maximum(shadow, smooth(0, 4 * SS, caster - height - s * 0.82))
    hollow = np.clip((blur(height, 7 * SS) - height) / (16 * SS), 0, 1)
    sunlit = np.clip(n @ sun, 0, None) * (1 - blur(shadow, 1) * 0.75)
    half = sun + np.array([0, 0, 1])
    half /= np.linalg.norm(half)
    gloss = np.clip(n @ half, 0, None) ** 26 * 0.055 * (1 - shadow)
    lit = colour * (sunlit[..., None] * np.array([1.72, 1.6, 1.4]) + np.array([0.5, 0.55, 0.62]) * (1 - hollow * 0.7)[..., None]) + gloss[..., None]
    lit = np.clip(lit, 0, None)
    lit = np.clip(lit * 1.06 / (1 + lit * 0.12), 0, 1) ** (1 / 1.18)
    return np.dstack([lit, np.clip(mask, 0, 1)])


def save(rgba, name, quality=84):
    h, w = rgba.shape[:2]
    img = Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), "RGBA").resize((w // SS, h // SS), Image.Resampling.LANCZOS)
    path = OUT / f"{name}.webp"
    img.save(path, quality=quality, method=6, alpha_quality=90)
    print(f"{name:12} {img.width} x {img.height}  {path.stat().st_size / 1024:.0f} KB")


def drawing(w, h, paint):
    img = Image.new("L", (w, h), 0)
    paint(ImageDraw.Draw(img))
    return np.asarray(img, np.float32) / 255


def rough(w, h, pad, seed, corner=5):
    """The outline of a sawn board: nearly straight, corners knocked off."""
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    wave = noise(w, h, 130 * SS, 4000, seed) * 1.1 * SS
    ends = noise(w, h, 4000, 9 * SS, seed + 1) * 0.9 * SS
    dx = np.minimum(x - pad + ends, w - 1 - pad - x + ends)
    dy = np.minimum(y - pad + wave, h - 1 - pad - y - wave)
    c = corner * SS
    out = np.where((dx < c) & (dy < c), c - np.hypot(c - dx, c - dy), np.minimum(dx, dy))
    return np.clip(out + 0.5, 0, 1).astype(np.float32)


def spaced(d, text, font, cx, y, gap):
    """Letters set by hand, centred on cx, as a router template spaces them."""
    widths = [d.textlength(c, font) for c in text]
    x = cx - (sum(widths) + gap * (len(text) - 1)) / 2
    for c, cw in zip(text, widths):
        d.text((x, y), c, 255, font, anchor="ls")
        x += cw + gap
    return x - gap


def pine(d, x, base, tall):
    """A spruce in five cuts."""
    for i in range(4):
        top, low, half = base - tall * (1 - i * 0.2), base - tall * (0.64 - i * 0.18), tall * (0.13 + i * 0.065)
        d.polygon([(x, top), (x + half, low), (x - half, low)], 255)
    d.rectangle([x - tall * 0.035, base - tall * 0.12, x + tall * 0.035, base], fill=255)


def title():
    """The big one: an arched board of five planks, a ridge and its brook, the name, and what it is."""
    w, h = 1200 * SS, 440 * SS
    s = SS

    def outline(d):
        shoulder, crown = 104 * s, 8 * s
        xs = np.linspace(0, 1, 160)
        top = [(210 * s + 780 * s * t, shoulder - (shoulder - crown) * np.sin(np.pi * t) ** 0.62) for t in xs]
        d.polygon([(22 * s, shoulder), *top, (1178 * s, shoulder), (1192 * s, shoulder + 14 * s), (1192 * s, 418 * s), (1178 * s, 432 * s), (22 * s, 432 * s), (8 * s, 418 * s), (8 * s, shoulder + 14 * s)], 255)

    mask = blur(drawing(w, h, outline), 1)
    height, colour = stack(w, h, 5, 41)
    colour = lichen(colour * 0.86, 61, 0.1 + 0.3 * smooth(0.86, 1, np.mgrid[0:h, 0:w][0] / h))
    border = np.clip(inside(mask, 24 * s), 0, None)
    line = smooth(14 * s, 15 * s, border) * smooth(20 * s, 19 * s, border)
    height, colour = rout(height, colour, line, YELLOW, 7, bit=3, deep=4)

    def scenery(d):
        ridge = [(392, 128), (440, 104), (468, 110), (520, 74), (546, 84), (600, 42), (640, 72), (662, 66), (716, 102), (748, 96), (808, 128)]
        d.line([(x * s, y * s) for x, y in ridge], 255, 8 * s, "curve")
        for x, y in (ridge[0], ridge[-1]):
            d.ellipse([(x - 4) * s, (y - 4) * s, (x + 4) * s, (y + 4) * s], 255)
        for x, tall in ((474, 40), (510, 54), (690, 54), (726, 40)):
            pine(d, x * s, 158 * s, tall * s)
        for row in (0, 1):
            pts = [(x * s, (136 + row * 15 + 4.5 * np.sin((x - 545 + row * 16) / 110 * np.pi * 4)) * s) for x in range(547 - row * 4, 654 + row * 4)]
            d.line(pts, 255, 6 * s, "curve")

    height, colour = rout(height, colour, blur(drawing(w, h, scenery), 1), CREAM, 17, bit=4, deep=6)

    name = ImageFont.truetype(str(FONT).format(700), 196 * s)
    height, colour = rout(height, colour, blur(drawing(w, h, lambda d: spaced(d, "RIPARION", name, w / 2, 334 * s, 14 * s)), 1), YELLOW, 23, bit=10, deep=19)
    small = ImageFont.truetype(str(FONT).format(700), 32 * s)
    height, colour = rout(height, colour, blur(drawing(w, h, lambda d: spaced(d, "A FIELD NATURALIST’S YEAR IN THE NORTH WOODS", small, w / 2, 394 * s, 3.4 * s)), 1), CREAM, 29, bit=3, deep=4)
    for x in (62, 1138):
        for y in (150, 380):
            height, colour = bolt(height, colour, x * s, y * s, 12 * s)
    save(light(height, colour, mask, 7), "title", 86)


def boards(name, w, h, inset, seeds):
    """Four different blank boards, one above another, for the menu to choose between."""
    w, h = w * SS, h * SS
    rows = []
    for i, seed in enumerate(seeds):
        height, colour = plank(w, h, seed, i % 2)
        for x in (inset * SS, w - inset * SS):
            height, colour = bolt(height, colour, x, h / 2, 8 * SS)
        rows.append(light(height, lichen(colour * 0.86, seed + 50, 0.08), rough(w, h, 3 * SS, seed + 60), 5))
    save(np.vstack(rows), name, 82)


def panel():
    w, h = 1040 * SS, 400 * SS
    mask = rough(w, h, 3 * SS, 305, 8)
    height, colour = stack(w, h, 4, 311, (0, 1, 0, 0))
    for x in (34, 1006):
        for y in (40, 360):
            height, colour = bolt(height, colour, x * SS, y * SS, 8 * SS)
    save(light(height, lichen(colour * 0.7, 320, 0.06), mask, 6), "panel", 80)


def post():
    """A squared timber, stood on end."""
    w, h = 2000 * SS, 76 * SS
    height, colour = plank(w, h, 505, 4)
    height, colour = height.T, colour.transpose(1, 0, 2)
    mask = np.ones_like(height)
    mask[:, :SS] = mask[:, -SS:] = 0
    save(light(height, colour * 0.72, mask, 9), "post", 74)


OUT.mkdir(parents=True, exist_ok=True)
title()
boards("long", 1040, 116, 34, (601, 702, 803, 904))
boards("short", 516, 84, 26, (611, 712, 813, 914))
panel()
post()

#!/usr/bin/env python3
"""Generate reproducible brand, web manifest, and Google Play Store assets for lingua-franca.

Outputs:
  public/icons/icon.svg
  public/icons/icon-192.png                  (192x192, RGB, opaque)
  public/icons/icon-512.png                  (512x512, RGB, opaque)
  store-assets/play-icon-512.png             (512x512, RGB, opaque, < 1 MB)
  store-assets/feature-graphic-1024x500.png  (1024x500, RGB, opaque)
  store-assets/android-icon-foreground-432.png (432x432, RGBA, inside 66% safe zone)
  store-assets/android-icon-background-432.png (432x432, RGB, opaque)
  store-assets/splash-1080x1920.png          (1080x1920, RGB, opaque)

All artwork is derived from a single parametric vector model so the SVG icon,
app icons, adaptive foreground, feature graphic, and splash screen stay visually
consistent.
"""

from __future__ import annotations

import math
import os
from pathlib import Path
from typing import Iterable, List, Sequence, Tuple

from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
ROOT = Path(__file__).resolve().parent.parent
PUBLIC_ICONS = ROOT / "public" / "icons"
STORE_ASSETS = ROOT / "store-assets"

# ---------------------------------------------------------------------------
# Editorial Ivory / Ink Palette (harmonized with reader Ivory theme)
# ---------------------------------------------------------------------------
IVORY_CENTER = (252, 249, 243)   # #fcf9f3 soft lit parchment
IVORY_BASE = (247, 243, 235)     # #f7f3eb primary parchment
IVORY_EDGE = (233, 224, 207)     # #e9e0cf gentle edge warmth
IVORY_HEX = "#f7f3eb"

INK = (31, 41, 51)               # #1f2933 deep ink charcoal
INK_HEX = "#1f2933"
INK_SOFT = (74, 85, 98)          # #4a5562 subtitle & secondary ink
INK_PROSE = (36, 49, 61)         # #24313d native-language prose bars
INK_PROSE_HEX = "#24313d"

PAGE_LEFT = (253, 251, 246)      # #fdfbf6 lit cream page
PAGE_LEFT_HEX = "#fdfbf6"
PAGE_RIGHT = (248, 243, 234)     # #f8f3ea subtly shaded facing page
PAGE_RIGHT_HEX = "#f8f3ea"
PAGE_EDGE = (231, 221, 202)      # #e7ddca stacked page leaves
PAGE_EDGE_HEX = "#e7ddca"
GUTTER_SHADOW = (31, 41, 51)     # blended at low alpha along spine

TERRACOTTA = (194, 93, 44)       # #c25d2c immersed target-language accent
TERRACOTTA_HEX = "#c25d2c"

TEAL = (31, 103, 102)            # #1f6766 silk bookmark ribbon
TEAL_DARK = (21, 74, 73)         # #154a49 subtle fold shade
TEAL_HEX = "#1f6766"

# ---------------------------------------------------------------------------
# Typography lookup
# ---------------------------------------------------------------------------
SERIF_BOLD_CANDIDATES = [
    "/usr/share/fonts/opentype/urw-base35/P052-Bold.otf",
    "/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
]
SERIF_ROMAN_CANDIDATES = [
    "/usr/share/fonts/opentype/urw-base35/P052-Roman.otf",
    "/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
]
SANS_REGULAR_CANDIDATES = [
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
]


def load_font(candidates: Sequence[str], size: int) -> ImageFont.FreeTypeFont:
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size=size)
    raise FileNotFoundError(f"None of the candidate fonts exist: {candidates}")


# ---------------------------------------------------------------------------
# Geometry helpers (canonical 512x512 coordinate space)
# ---------------------------------------------------------------------------
Point = Tuple[float, float]


def cubic_bezier(p0: Point, p1: Point, p2: Point, p3: Point, steps: int = 36) -> List[Point]:
    pts: List[Point] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
        pts.append((x, y))
    return pts


def quad_bezier(p0: Point, p1: Point, p2: Point, steps: int = 36) -> List[Point]:
    pts: List[Point] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = mt**2 * p0[0] + 2 * mt * t * p1[0] + t**2 * p2[0]
        y = mt**2 * p0[1] + 2 * mt * t * p1[1] + t**2 * p2[1]
        pts.append((x, y))
    return pts


def scale_pts(pts: Iterable[Point], s: float, ox: float = 0.0, oy: float = 0.0) -> List[Point]:
    return [(ox + x * s, oy + y * s) for x, y in pts]


def page_arch_y(u: float, amplitude: float = 1.0) -> float:
    """Relative vertical arch offset for a point at normalized horizontal u in [0, 1].

    u = 0 is the outer page edge, u = 1 is the center spine.
    Matches the gentle upward swell of an open book page.
    """
    return (-22.0 * math.sin(math.pi * (u ** 0.94)) + 15.0 * (u ** 2.35)) * amplitude


def left_page_y(x: float, base_y: float, amplitude: float = 1.0) -> float:
    u = max(0.0, min(1.0, (x - 92.0) / (256.0 - 92.0)))
    return base_y + page_arch_y(u, amplitude)


def right_page_y(x: float, base_y: float, amplitude: float = 1.0) -> float:
    u = max(0.0, min(1.0, (420.0 - x) / (420.0 - 256.0)))
    return base_y + page_arch_y(u, amplitude)


def build_left_page_poly(offset_y: float = 0.0, inset_x: float = 0.0) -> List[Point]:
    x0 = 92.0 + inset_x
    x1 = 256.0
    xs_top = [x0 + (x1 - x0) * (i / 36.0) for i in range(37)]
    top = [(x, left_page_y(x, 142.0 + offset_y)) for x in xs_top]
    bot = [(x, left_page_y(x, 336.0 + offset_y)) for x in reversed(xs_top)]
    return top + bot


def build_right_page_poly(offset_y: float = 0.0, inset_x: float = 0.0) -> List[Point]:
    x0 = 256.0
    x1 = 420.0 - inset_x
    xs_top = [x0 + (x1 - x0) * (i / 36.0) for i in range(37)]
    top = [(x, right_page_y(x, 142.0 + offset_y)) for x in xs_top]
    bot = [(x, right_page_y(x, 336.0 + offset_y)) for x in reversed(xs_top)]
    return top + bot


def build_ribbon_poly(
    x_start: float,
    x_end: float,
    side: str,
    base_y: float,
    half_h: float = 9.5,
    arch_amp: float = 0.58,
) -> List[Point]:
    """Build a smoothly curved pill-capped prose bar following the page arch."""
    y_fn = left_page_y if side == "left" else right_page_y
    r = half_h

    # Short segments render cleanly as a true circle (prevents inverted cap overlap)
    if (x_end - x_start) <= r * 2.0 + 1.0:
        cx = (x_start + x_end) / 2.0
        cy = y_fn(cx, base_y, arch_amp)
        return [
            (cx + math.cos(2.0 * math.pi * i / 28.0) * r, cy + math.sin(2.0 * math.pi * i / 28.0) * r)
            for i in range(28)
        ]

    steps = 18
    cx0 = x_start + r
    cx1 = x_end - r

    # Sample centerline points + local tangent normals
    xs = [cx0 + (cx1 - cx0) * (i / steps) for i in range(steps + 1)]
    centers = [(x, y_fn(x, base_y, arch_amp)) for x in xs]
    normals: List[Point] = []
    for i in range(len(centers)):
        p_prev = centers[max(0, i - 1)]
        p_next = centers[min(len(centers) - 1, i + 1)]
        dx = p_next[0] - p_prev[0]
        dy = p_next[1] - p_prev[1]
        length = math.hypot(dx, dy) or 1.0
        normals.append((-dy / length, dx / length))

    pts_top: List[Point] = []
    pts_bot: List[Point] = []
    for (cx, cy), (nx, ny) in zip(centers, normals):
        pts_top.append((cx - nx * r, cy - ny * r))
        pts_bot.append((cx + nx * r, cy + ny * r))

    # Right semicircle cap
    rcx, rcy = centers[-1]
    rnx, rny = normals[-1]
    end_angle = math.atan2(-rny, -rnx)
    right_cap: List[Point] = []
    for i in range(1, 14):
        ang = end_angle + math.pi * (i / 14.0)
        right_cap.append((rcx + math.cos(ang) * r, rcy + math.sin(ang) * r))

    # Left semicircle cap
    lcx, lcy = centers[0]
    lnx, lny = normals[0]
    start_angle = math.atan2(lny, lnx)
    left_cap: List[Point] = []
    for i in range(1, 14):
        ang = start_angle + math.pi * (i / 14.0)
        left_cap.append((lcx + math.cos(ang) * r, lcy + math.sin(ang) * r))

    return pts_top + right_cap + list(reversed(pts_bot)) + left_cap


def build_cover_poly() -> List[Point]:
    """Deep ink hardcover cradle beneath the open book spread."""
    # Bottom edge runs gently from outer left to outer right with a slight dip at the spine
    left_x, right_x = 68.0, 444.0
    top_y = 166.0
    bot_outer_y = 358.0
    bot_spine_y = 374.0
    r = 16.0

    pts: List[Point] = []
    # Top-left corner
    pts.append((left_x + r, top_y))
    pts.append((right_x - r, top_y))
    # Top-right rounded corner
    pts.extend(quad_bezier((right_x - r, top_y), (right_x, top_y), (right_x, top_y + r), 10))
    # Right edge
    pts.append((right_x, bot_outer_y - r))
    # Bottom-right rounded corner
    pts.extend(quad_bezier((right_x, bot_outer_y - r), (right_x, bot_outer_y), (right_x - r, bot_outer_y), 10))
    # Bottom right sweep toward spine dip
    pts.extend(cubic_bezier(
        (right_x - r, bot_outer_y),
        (320.0, bot_outer_y),
        (286.0, bot_outer_y + 2.0),
        (274.0, bot_spine_y - 4.0),
        18,
    ))
    # Center spine bottom arc
    pts.extend(quad_bezier(
        (274.0, bot_spine_y - 4.0),
        (256.0, bot_spine_y + 8.0),
        (238.0, bot_spine_y - 4.0),
        16,
    ))
    # Bottom left sweep away from spine dip
    pts.extend(cubic_bezier(
        (238.0, bot_spine_y - 4.0),
        (226.0, bot_outer_y + 2.0),
        (192.0, bot_outer_y),
        (left_x + r, bot_outer_y),
        18,
    ))
    # Bottom-left rounded corner
    pts.extend(quad_bezier((left_x + r, bot_outer_y), (left_x, bot_outer_y), (left_x, bot_outer_y - r), 10))
    # Left edge
    pts.append((left_x, top_y + r))
    # Top-left rounded corner
    pts.extend(quad_bezier((left_x, top_y + r), (left_x, top_y), (left_x + r, top_y), 10))
    return pts


def build_bookmark_poly() -> List[Point]:
    """Classic silk swallowtail bookmark emerging cleanly below the spine."""
    x_l, x_r, x_c = 242.0, 270.0, 256.0
    y_top, y_bot, y_notch = 340.0, 412.0, 395.0
    return [(x_l, y_top), (x_r, y_top), (x_r, y_bot), (x_c, y_notch), (x_l, y_bot)]


# Progressive diglot prose bars: (side, row_y, [(x0, x1, color_rgb, color_hex), ...])
# Left page starts predominantly Deep Ink and gradually introduces Terracotta;
# Right page weaves further into Terracotta, concluding in full flow.
PROSE_BARS: List[Tuple[str, float, List[Tuple[float, float, Tuple[int, int, int], str]]]] = [
    # Left page (content spans x = 114..234)
    ("left", 190.0, [
        (114.0, 234.0, INK_PROSE, INK_PROSE_HEX),
    ]),
    ("left", 238.0, [
        (114.0, 186.0, INK_PROSE, INK_PROSE_HEX),
        (197.0, 234.0, TERRACOTTA, TERRACOTTA_HEX),
    ]),
    ("left", 286.0, [
        (114.0, 146.0, INK_PROSE, INK_PROSE_HEX),
        (157.0, 198.0, TERRACOTTA, TERRACOTTA_HEX),
        (209.0, 234.0, INK_PROSE, INK_PROSE_HEX),
    ]),
    # Right page (content spans x = 278..398)
    ("right", 190.0, [
        (278.0, 342.0, TERRACOTTA, TERRACOTTA_HEX),
        (353.0, 398.0, INK_PROSE, INK_PROSE_HEX),
    ]),
    ("right", 238.0, [
        (278.0, 306.0, INK_PROSE, INK_PROSE_HEX),
        (317.0, 398.0, TERRACOTTA, TERRACOTTA_HEX),
    ]),
    ("right", 286.0, [
        (278.0, 398.0, TERRACOTTA, TERRACOTTA_HEX),
    ]),
]


# ---------------------------------------------------------------------------
# Background rendering
# ---------------------------------------------------------------------------
def make_parchment_bg(width: int, height: int, center_y_ratio: float = 0.48, vignette: float = 1.0) -> Image.Image:
    """Create a serene warm ivory parchment canvas with gentle radial illumination."""
    # Compute low-res gradient and smoothly upscale for speed & silky banding-free tone
    gw = 256
    gh = max(128, int(round(256 * height / width)))
    grad = Image.new("RGB", (gw, gh))
    px = grad.load()

    cx = gw * 0.5
    cy = gh * center_y_ratio
    max_r = math.hypot(gw * 0.58, gh * 0.62)

    for y in range(gh):
        dy = y - cy
        for x in range(gw):
            dx = x - cx
            t = min(1.0, math.hypot(dx, dy) / max_r)
            # Smooth easing from luminous center -> warm base -> soft edge
            t = (t ** 1.35) * vignette
            if t < 0.45:
                u = t / 0.45
                c = tuple(int(round(IVORY_CENTER[i] * (1 - u) + IVORY_BASE[i] * u)) for i in range(3))
            else:
                u = min(1.0, (t - 0.45) / 0.55)
                c = tuple(int(round(IVORY_BASE[i] * (1 - u) + IVORY_EDGE[i] * u)) for i in range(3))
            px[x, y] = c

    return grad.resize((width, height), Image.Resampling.BICUBIC)


# ---------------------------------------------------------------------------
# Emblem rendering (supersampled Pillow RGBA layer)
# ---------------------------------------------------------------------------
def render_emblem_rgba(
    canvas_w: int,
    canvas_h: int,
    emblem_scale: float = 1.0,
    center_x: float | None = None,
    center_y: float | None = None,
    shadow: bool = True,
    supersample: int = 4,
) -> Image.Image:
    """Render the lingua-franca open-book emblem onto a transparent RGBA image.

    `emblem_scale = 1.0` maps the canonical 512x512 coordinate space directly
    onto a 512px reference box.
    """
    ss = supersample
    cw = canvas_w * ss
    ch = canvas_h * ss

    cx = (canvas_w / 2.0 if center_x is None else center_x) * ss
    cy = (canvas_h / 2.0 if center_y is None else center_y) * ss

    # Canonical emblem geometric center is (256, 268) so cover+pages+bookmark sit balanced
    s = emblem_scale * ss
    ox = cx - 256.0 * s
    oy = cy - 266.0 * s

    def tf(pts: Iterable[Point]) -> List[Point]:
        return scale_pts(pts, s, ox, oy)

    layer = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))

    cover_pts = tf(build_cover_poly())
    left_edge_pts = tf(build_left_page_poly(offset_y=12.0, inset_x=1.5))
    right_edge_pts = tf(build_right_page_poly(offset_y=12.0, inset_x=1.5))
    left_page_pts = tf(build_left_page_poly(offset_y=0.0))
    right_page_pts = tf(build_right_page_poly(offset_y=0.0))
    bookmark_pts = tf(build_bookmark_poly())

    # Optional subtle grounded editorial drop shadow
    if shadow:
        sh = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        dy = 12.0 * s
        sh_cover = [(x, y + dy) for x, y in cover_pts]
        sh_bm = [(x, y + dy * 0.65) for x, y in bookmark_pts]
        sd.polygon(sh_cover, fill=(*INK, 34))
        sd.polygon(sh_bm, fill=(*INK, 26))
        sh = sh.filter(ImageFilter.GaussianBlur(radius=14.0 * s))
        layer.alpha_composite(sh)

    draw = ImageDraw.Draw(layer)

    # 1. Hardcover cradle
    draw.polygon(cover_pts, fill=(*INK, 255))

    # 2. Stacked page leaves peeking between cover and open spread
    draw.polygon(left_edge_pts, fill=(*PAGE_EDGE, 255))
    draw.polygon(right_edge_pts, fill=(*PAGE_EDGE, 255))
    edge_stroke = max(1, int(round(3.5 * s)))
    draw.line(left_edge_pts + [left_edge_pts[0]], fill=(*INK, 255), width=edge_stroke, joint="curve")
    draw.line(right_edge_pts + [right_edge_pts[0]], fill=(*INK, 255), width=edge_stroke, joint="curve")

    # 3. Bookmark ribbon (drawn opaque first, then fold shadow via alpha_composite!)
    draw.polygon(bookmark_pts, fill=(*TEAL, 255))
    bm_overlay = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    bod = ImageDraw.Draw(bm_overlay)
    fold_top = tf([(242.0, 340.0), (270.0, 340.0), (270.0, 376.0), (242.0, 376.0)])
    bod.polygon(fold_top, fill=(*TEAL_DARK, 115))
    bod.line(tf([(256.0, 355.0), (256.0, 391.0)]), fill=(255, 255, 255, 62), width=max(1, int(round(2.6 * s))))
    layer.alpha_composite(bm_overlay)
    draw = ImageDraw.Draw(layer)
    # Crisp fine outline on bookmark ribbon
    bm_stroke = max(1, int(round(4.0 * s)))
    draw.line(bookmark_pts + [bookmark_pts[0]], fill=(*INK, 255), width=bm_stroke, joint="curve")
    # Rounded bottom tip dots so swallowtail points stay smooth
    bm_r = bm_stroke / 2.0
    for bx, by in tf([(242.0, 412.0), (270.0, 412.0), (256.0, 395.0)]):
        draw.ellipse((bx - bm_r, by - bm_r, bx + bm_r, by + bm_r), fill=(*INK, 255))

    # 4. Open curved pages
    draw.polygon(left_page_pts, fill=(*PAGE_LEFT, 255))
    draw.polygon(right_page_pts, fill=(*PAGE_RIGHT, 255))

    # 5. Subtle gutter shadow hugging the spine for tactile paper fold
    gutter = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    gd = ImageDraw.Draw(gutter)
    spine_top_y = left_page_y(256.0, 142.0)
    spine_bot_y = left_page_y(256.0, 336.0)
    for i in range(18):
        frac = 1.0 - (i / 18.0)
        alpha = int(round(20 * (frac ** 1.8)))
        hw = (i + 1) * 1.9
        l_pts = tf([(256.0 - hw, spine_top_y + 2.0), (256.0, spine_top_y + 2.0), (256.0, spine_bot_y), (256.0 - hw, spine_bot_y)])
        gd.polygon(l_pts, fill=(*GUTTER_SHADOW, alpha))
        r_pts = tf([(256.0, spine_top_y + 2.0), (256.0 + hw * 1.25, spine_top_y + 2.0), (256.0 + hw * 1.25, spine_bot_y), (256.0, spine_bot_y)])
        gd.polygon(r_pts, fill=(*GUTTER_SHADOW, int(alpha * 1.35)))
    mask = Image.new("L", (cw, ch), 0)
    md = ImageDraw.Draw(mask)
    md.polygon(left_page_pts, fill=255)
    md.polygon(right_page_pts, fill=255)
    gutter_clipped = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    gutter_clipped.paste(gutter, (0, 0), mask)
    layer.alpha_composite(gutter_clipped)

    draw = ImageDraw.Draw(layer)

    # 6. Progressive diglot prose bars on both pages
    for side, row_y, segments in PROSE_BARS:
        for x0, x1, color_rgb, _ in segments:
            bar_pts = tf(build_ribbon_poly(x0, x1, side, row_y, half_h=9.5, arch_amp=0.58))
            draw.polygon(bar_pts, fill=(*color_rgb, 255))

    # 7. Crisp ink page contours & rounded corner/spine caps (prevents miter nicks)
    page_stroke = max(2, int(round(10.0 * s)))
    draw.line(left_page_pts + [left_page_pts[0]], fill=(*INK, 255), width=page_stroke, joint="curve")
    draw.line(right_page_pts + [right_page_pts[0]], fill=(*INK, 255), width=page_stroke, joint="curve")

    cap_r = page_stroke / 2.0
    corner_pts = [
        (92.0, left_page_y(92.0, 142.0)),
        (92.0, left_page_y(92.0, 336.0)),
        (420.0, right_page_y(420.0, 142.0)),
        (420.0, right_page_y(420.0, 336.0)),
        (256.0, spine_top_y),
        (256.0, spine_bot_y),
    ]
    for cxp, cyp in tf(corner_pts):
        draw.ellipse((cxp - cap_r, cyp - cap_r, cxp + cap_r, cyp + cap_r), fill=(*INK, 255))

    return layer.resize((canvas_w, canvas_h), Image.Resampling.LANCZOS)


# ---------------------------------------------------------------------------
# SVG generation (exact parametric match)
# ---------------------------------------------------------------------------
def pts_to_svg_path(pts: Sequence[Point], close: bool = True) -> str:
    if not pts:
        return ""
    coords = [f"{pts[0][0]:.2f},{pts[0][1]:.2f}"] + [f"{x:.2f},{y:.2f}" for x, y in pts[1:]]
    suffix = " Z" if close else ""
    return "M " + " L ".join(coords) + suffix


def write_icon_svg(path: Path) -> None:
    cover_d = pts_to_svg_path(build_cover_poly())
    left_edge_d = pts_to_svg_path(build_left_page_poly(offset_y=12.0, inset_x=1.5))
    right_edge_d = pts_to_svg_path(build_right_page_poly(offset_y=12.0, inset_x=1.5))
    left_page_d = pts_to_svg_path(build_left_page_poly(offset_y=0.0))
    right_page_d = pts_to_svg_path(build_right_page_poly(offset_y=0.0))
    bookmark_d = pts_to_svg_path(build_bookmark_poly())

    prose_paths: List[str] = []
    for side, row_y, segments in PROSE_BARS:
        for x0, x1, _, color_hex in segments:
            d = pts_to_svg_path(build_ribbon_poly(x0, x1, side, row_y, half_h=9.5, arch_amp=0.58))
            prose_paths.append(f'    <path d="{d}" fill="{color_hex}"/>')

    spine_top_y = left_page_y(256.0, 142.0)
    spine_bot_y = left_page_y(256.0, 336.0)

    # Shift emblem vertically by -10px to match optical center (256, 266 -> 256, 256)
    svg = f"""<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="lingua-franca">
  <defs>
    <radialGradient id="parchment" cx="50%" cy="47%" r="68%">
      <stop offset="0%" stop-color="#fcf9f3"/>
      <stop offset="48%" stop-color="{IVORY_HEX}"/>
      <stop offset="100%" stop-color="#e9e0cf"/>
    </radialGradient>
    <clipPath id="spreadClip">
      <path d="{left_page_d}"/>
      <path d="{right_page_d}"/>
    </clipPath>
    <linearGradient id="gutterLeft" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="{INK_HEX}" stop-opacity="0"/>
      <stop offset="100%" stop-color="{INK_HEX}" stop-opacity="0.08"/>
    </linearGradient>
    <linearGradient id="gutterRight" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="{INK_HEX}" stop-opacity="0.11"/>
      <stop offset="100%" stop-color="{INK_HEX}" stop-opacity="0"/>
    </linearGradient>
    <filter id="softShadow" x="-15%" y="-15%" width="130%" height="140%">
      <feDropShadow dx="0" dy="10" stdDeviation="11" flood-color="{INK_HEX}" flood-opacity="0.14"/>
    </filter>
  </defs>

  <rect width="512" height="512" fill="url(#parchment)"/>

  <g transform="translate(0, -10)" filter="url(#softShadow)">
    <path d="{cover_d}" fill="{INK_HEX}"/>
    <path d="{left_edge_d}" fill="{PAGE_EDGE_HEX}" stroke="{INK_HEX}" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="{right_edge_d}" fill="{PAGE_EDGE_HEX}" stroke="{INK_HEX}" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="{bookmark_d}" fill="{TEAL_HEX}"/>
    <rect x="242" y="340" width="28" height="36" fill="#154a49" fill-opacity="0.45"/>
    <line x1="256" y1="355" x2="256" y2="391" stroke="#ffffff" stroke-opacity="0.24" stroke-width="2.6" stroke-linecap="round"/>
    <path d="{bookmark_d}" fill="none" stroke="{INK_HEX}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="{left_page_d}" fill="{PAGE_LEFT_HEX}"/>
    <path d="{right_page_d}" fill="{PAGE_RIGHT_HEX}"/>
    <g clip-path="url(#spreadClip)">
      <rect x="222" y="108" width="34" height="270" fill="url(#gutterLeft)"/>
      <rect x="256" y="108" width="42" height="270" fill="url(#gutterRight)"/>
    </g>
{chr(10).join(prose_paths)}
    <path d="{left_page_d}" fill="none" stroke="{INK_HEX}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="{right_page_d}" fill="none" stroke="{INK_HEX}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="92" cy="{left_page_y(92.0, 142.0):.2f}" r="5" fill="{INK_HEX}"/>
    <circle cx="92" cy="{left_page_y(92.0, 336.0):.2f}" r="5" fill="{INK_HEX}"/>
    <circle cx="420" cy="{right_page_y(420.0, 142.0):.2f}" r="5" fill="{INK_HEX}"/>
    <circle cx="420" cy="{right_page_y(420.0, 336.0):.2f}" r="5" fill="{INK_HEX}"/>
    <circle cx="256" cy="{spine_top_y:.2f}" r="5" fill="{INK_HEX}"/>
    <circle cx="256" cy="{spine_bot_y:.2f}" r="5" fill="{INK_HEX}"/>
  </g>
</svg>
"""
    path.write_text(svg, encoding="utf-8")


# ---------------------------------------------------------------------------
# Asset builders
# ---------------------------------------------------------------------------
def build_app_icon(size: int, out_path: Path) -> None:
    """Opaque RGB full-bleed square icon (Google Play & web manifest)."""
    bg = make_parchment_bg(size, size, center_y_ratio=0.47, vignette=0.95).convert("RGBA")
    emblem = render_emblem_rgba(
        size,
        size,
        emblem_scale=size / 512.0,
        center_x=size / 2.0,
        center_y=size / 2.0,
        shadow=True,
        supersample=4 if size <= 512 else 2,
    )
    bg.alpha_composite(emblem)
    rgb = bg.convert("RGB")
    rgb.save(out_path, format="PNG", optimize=True)


def build_android_adaptive_layers(fg_path: Path, bg_path: Path) -> Tuple[Tuple[int, int, int, int], float]:
    """Build 432x432 Android adaptive icon background (RGB) and foreground (RGBA).

    Returns (bbox, max_radius_from_center) of non-transparent pixels in foreground
    to prove strict compliance with the 66% (~285px diameter / 142.5px radius) safe zone.
    """
    size = 432
    # Background: subtle serene warm ivory gradient
    bg = make_parchment_bg(size, size, center_y_ratio=0.5, vignette=0.88).convert("RGB")
    bg.save(bg_path, format="PNG", optimize=True)

    # Foreground: emblem scaled to sit strictly inside Android's 66% center safe zone.
    # Canonical emblem spans ~376px wide (68..444) and ~286px tall (126..412).
    # At scale 0.605: width ≈ 227px, height ≈ 173px -> well inside 285x285 safe box.
    fg = render_emblem_rgba(
        size,
        size,
        emblem_scale=0.605,
        center_x=size / 2.0,
        center_y=size / 2.0,
        shadow=False,
        supersample=4,
    )
    fg.save(fg_path, format="PNG", optimize=True)

    # Measure exact opaque/visible pixel footprint
    alpha = fg.getchannel("A")
    bbox = alpha.getbbox() or (0, 0, 0, 0)
    cx = cy = size / 2.0
    max_r = 0.0
    apx = alpha.load()
    for y in range(bbox[1], bbox[3]):
        for x in range(bbox[0], bbox[2]):
            if apx[x, y] > 8:
                d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
                if d > max_r:
                    max_r = d
    return bbox, max_r


def draw_tracked_text(
    draw: ImageDraw.ImageDraw,
    pos: Tuple[float, float],
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: Tuple[int, int, int] | Tuple[int, int, int, int],
    tracking: float = 0.0,
    anchor: str = "la",
) -> float:
    """Draw text with subtle custom letter-spacing and return total advance width."""
    widths = [draw.textlength(ch, font=font) for ch in text]
    total_w = sum(widths) + tracking * max(0, len(text) - 1)
    x, y = pos
    if anchor.startswith("m"):
        x -= total_w / 2.0
    elif anchor.startswith("r"):
        x -= total_w

    cursor = x
    v_anchor = "l" + (anchor[1] if len(anchor) > 1 else "a")
    for ch, w in zip(text, widths):
        draw.text((cursor, y), ch, font=font, fill=fill, anchor=v_anchor)
        cursor += w + tracking
    return total_w


def draw_editorial_rule(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    total_w: float,
    thickness: float,
) -> None:
    """Draw a minimal three-part progressive accent bar echoing the emblem palette."""
    gap = thickness * 1.9
    seg_w = (total_w - gap * 2)
    w1 = seg_w * 0.44
    w2 = seg_w * 0.36
    w3 = seg_w * 0.20
    r = thickness / 2.0
    cx = x
    draw.rounded_rectangle((cx, y, cx + w1, y + thickness), radius=r, fill=(*INK, 255))
    cx += w1 + gap
    draw.rounded_rectangle((cx, y, cx + w2, y + thickness), radius=r, fill=(*TERRACOTTA, 255))
    cx += w2 + gap
    draw.rounded_rectangle((cx, y, cx + w3, y + thickness), radius=r, fill=(*TEAL, 255))


def build_feature_graphic(out_path: Path) -> None:
    """1024x500 opaque RGB Google Play feature graphic."""
    w, h = 1024, 500
    ss = 2
    canvas = make_parchment_bg(w * ss, h * ss, center_y_ratio=0.5, vignette=0.92).convert("RGBA")

    draw = ImageDraw.Draw(canvas)
    # Refined double hairline bookplate border
    m1 = 22 * ss
    m2 = 28 * ss
    draw.rectangle((m1, m1, w * ss - m1, h * ss - m1), outline=(*INK, 42), width=max(1, int(1.5 * ss)))
    draw.rectangle((m2, m2, w * ss - m2, h * ss - m2), outline=(*INK, 18), width=max(1, int(1.0 * ss)))

    # Corner subtle terracotta ticks for literary craft
    tick = 14 * ss
    tick_w = max(2, int(2 * ss))
    for cx, cy, sx, sy in [
        (m1, m1, 1, 1),
        (w * ss - m1, m1, -1, 1),
        (m1, h * ss - m1, 1, -1),
        (w * ss - m1, h * ss - m1, -1, -1),
    ]:
        draw.line((cx, cy, cx + sx * tick, cy), fill=(*TERRACOTTA, 145), width=tick_w)
        draw.line((cx, cy, cx, cy + sy * tick), fill=(*TERRACOTTA, 145), width=tick_w)

    # Left open-book emblem
    emblem = render_emblem_rgba(
        w,
        h,
        emblem_scale=0.63,
        center_x=238.0,
        center_y=252.0,
        shadow=True,
        supersample=3,
    ).resize((w * ss, h * ss), Image.Resampling.LANCZOS)
    canvas.alpha_composite(emblem)

    # Vertical hairline divider between emblem and wordmark
    draw = ImageDraw.Draw(canvas)
    div_x = 396 * ss
    draw.line((div_x, 154 * ss, div_x, 346 * ss), fill=(*INK, 44), width=max(1, int(1.5 * ss)))

    # Wordmark + subtitle (right column)
    tx = 446 * ss
    font_title = load_font(SERIF_BOLD_CANDIDATES, int(68 * ss))
    font_sub = load_font(SANS_REGULAR_CANDIDATES, int(23 * ss))

    # Progressive accent bar above wordmark
    draw_editorial_rule(draw, tx, 180 * ss, 120 * ss, 5.5 * ss)

    # Main wordmark
    draw_tracked_text(
        draw,
        (tx, 204 * ss),
        "lingua-franca",
        font_title,
        fill=(*INK, 255),
        tracking=-0.8 * ss,
        anchor="la",
    )

    # Subtitle
    draw_tracked_text(
        draw,
        (tx + 2 * ss, 293 * ss),
        "Read ebooks. Learn languages progressively.",
        font_sub,
        fill=(*INK_SOFT, 255),
        tracking=0.15 * ss,
        anchor="la",
    )

    out = canvas.resize((w, h), Image.Resampling.LANCZOS).convert("RGB")
    out.save(out_path, format="PNG", optimize=True)


def build_splash_screen(out_path: Path) -> None:
    """1080x1920 opaque RGB serene ivory splash screen."""
    w, h = 1080, 1920
    # Borderless parchment so splash crops gracefully across any phone aspect ratio
    canvas = make_parchment_bg(w, h, center_y_ratio=0.45, vignette=0.82).convert("RGBA")

    # Centered emblem slightly above optical midpoint
    emblem = render_emblem_rgba(
        w,
        h,
        emblem_scale=0.82,
        center_x=w / 2.0,
        center_y=845.0,
        shadow=True,
        supersample=3,
    )
    canvas.alpha_composite(emblem)

    # Wordmark centered beneath emblem
    draw = ImageDraw.Draw(canvas)
    font_title = load_font(SERIF_BOLD_CANDIDATES, 78)
    draw_tracked_text(
        draw,
        (w / 2.0, 1026.0),
        "lingua-franca",
        font_title,
        fill=(*INK, 255),
        tracking=-0.5,
        anchor="ma",
    )

    # Quiet progressive three-segment accent mark below wordmark
    rule_w = 142.0
    draw_editorial_rule(draw, (w - rule_w) / 2.0, 1142.0, rule_w, 6.0)

    out = canvas.convert("RGB")
    out.save(out_path, format="PNG", optimize=True)


# ---------------------------------------------------------------------------
# Entrypoint & verification
# ---------------------------------------------------------------------------
def main() -> None:
    PUBLIC_ICONS.mkdir(parents=True, exist_ok=True)
    STORE_ASSETS.mkdir(parents=True, exist_ok=True)

    svg_path = PUBLIC_ICONS / "icon.svg"
    icon_192_path = PUBLIC_ICONS / "icon-192.png"
    icon_512_path = PUBLIC_ICONS / "icon-512.png"
    play_icon_path = STORE_ASSETS / "play-icon-512.png"
    feature_path = STORE_ASSETS / "feature-graphic-1024x500.png"
    fg_path = STORE_ASSETS / "android-icon-foreground-432.png"
    bg_path = STORE_ASSETS / "android-icon-background-432.png"
    splash_path = STORE_ASSETS / "splash-1080x1920.png"

    write_icon_svg(svg_path)
    build_app_icon(192, icon_192_path)
    build_app_icon(512, icon_512_path)
    build_app_icon(512, play_icon_path)
    build_feature_graphic(feature_path)
    fg_bbox, fg_max_r = build_android_adaptive_layers(fg_path, bg_path)
    build_splash_screen(splash_path)

    # Report verification summary
    safe_limit = 432 * 0.66 / 2.0  # 142.56 px radius (285.12 px diameter)
    outputs = [
        svg_path,
        icon_192_path,
        icon_512_path,
        play_icon_path,
        feature_path,
        fg_path,
        bg_path,
        splash_path,
    ]
    print("Generated assets:")
    for p in outputs:
        rel = p.relative_to(ROOT)
        size_kb = p.stat().st_size / 1024.0
        if p.suffix == ".png":
            with Image.open(p) as im:
                print(f"  {rel}: {im.width}x{im.height} mode={im.mode} {size_kb:.1f} KB")
        else:
            print(f"  {rel}: SVG {size_kb:.1f} KB")

    fg_w = fg_bbox[2] - fg_bbox[0]
    fg_h = fg_bbox[3] - fg_bbox[1]
    print(
        f"\nAndroid adaptive foreground safe zone check:\n"
        f"  visible bbox: {fg_bbox} -> {fg_w}x{fg_h} px (limit <= 285x285 px)\n"
        f"  max pixel radius from center: {fg_max_r:.1f} px (limit <= {safe_limit:.1f} px)"
    )
    if fg_w > 285 or fg_h > 285 or fg_max_r > safe_limit:
        raise SystemExit("ERROR: Android adaptive foreground exceeds 66% safe zone!")


if __name__ == "__main__":
    main()

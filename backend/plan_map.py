"""Render the map used by the evacuation-plan PDF.

The picture reproduces the hazard map page (frontend/map.html + mapkit.js) as
closely as a server-side image can: OpenStreetMap street tiles, the city's
flood / landslide shading, the dashed boundary, active faults, the walking
route with the alternative routes, the same start / evacuation-center pins,
the same white tooltip labels and the OpenStreetMap attribution.

Tiles come from tile.openstreetmap.org with a contactable User-Agent (OSM's
tile policy) and are cached under backend/data/tiles, so a neighbourhood is
downloaded once and later PDFs need no network. If a tile cannot be reached
(or USE_TILES is False) the streets are left out and the hazard layers are
drawn on the plain map background instead, so a plan is always produced.

There are no settings for this: the tile server and user agent are fixed in
this module, and the legend itself is drawn by plan_pdf below the image.
"""
import io
import json
import logging
import math
import os
import tempfile
import threading
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import settings

log = logging.getLogger(__name__)

W, H = 1400, 900                 # rendered pixels; printed across A4 at ~200 dpi
MIN_ZOOM, MAX_ZOOM = 13, 18      # print frames tighter than the website's maxZoom 16
DEFAULT_ZOOM = 14                # used when there is no route to frame
PAD = 110                        # pixels kept free around the route
S = 1.9                          # CSS px on the website -> canvas px

# OpenStreetMap tiles (fixed here on purpose - no environment settings).
TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
TILE_AGENT = "LilikasNaGa/1.0 (lilikasnaga@gmail.com)"
TILE_DIR = settings.DATA_DIR / "tiles"
try:
    TILE_DIR.mkdir(parents=True, exist_ok=True)
    _probe = TILE_DIR / ".write-test"
    _probe.write_text("1")
    _probe.unlink()
except OSError:
    import tempfile
    from pathlib import Path
    TILE_DIR = Path(tempfile.gettempdir()) / "lilikas-tiles"
TILE_TIMEOUT = 8.0                # hosted servers (Vercel) can be slow to reach the tile server
TILE_WORKERS = 8
MAX_TILE_FILES = 1500            # the cache is pruned to about this size
USE_TILES = True                 # tests turn this off so they never hit the network

# Same palette as frontend/assets/js/mapkit.js and theme.css.
FLOOD = ((158, 197, 234), (79, 143, 208), (31, 90, 166))
SLIDE = ((240, 207, 138), (215, 155, 59), (168, 99, 26))
BOUNDARY = (95, 112, 131)        # --slate, the dashed city outline
FAULT = (211, 47, 47)            # --red fault dots
ROUTE = (211, 47, 47)            # --red, the selected route
ROUTE_ALT = (138, 152, 169)      # --slate-l, the other routes
START = (211, 47, 47)            # --red, the "you" dot
OPEN = (35, 118, 96)             # --green, an open center pin
FULL = (211, 47, 47)
CLOSED = (147, 97, 22)
OTHER = (89, 98, 122)
NAVY = (11, 37, 69)              # --navy label text
SLATE = (95, 112, 131)           # --slate
LAND = (242, 239, 233)           # OSM land colour, used when there are no tiles
MAPBG = (220, 228, 218)          # --map-1, the page's empty-map background

_layers = {}                     # name -> (file stamp, parsed data)
_writes = [0]
_write_lock = threading.Lock()


# ----------------------------------------------------------------------
# Web Mercator
# ----------------------------------------------------------------------
def _world(lat, lon, zoom):
    scale = 256 * (2 ** zoom)
    x = (lon + 180.0) / 360.0 * scale
    s = math.sin(math.radians(lat))
    y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * scale
    return x, y


def _points(origin, best):
    """Everything that must be visible: the start, the route and the center."""
    pts = [(float(origin[0]), float(origin[1]))]
    for p in (best or {}).get("geometry") or []:
        try:
            pts.append((float(p[0]), float(p[1])))
        except (TypeError, ValueError, IndexError):
            continue
    center = (best or {}).get("center") or {}
    if center.get("lat") is not None and center.get("lon") is not None:
        try:
            pts.append((float(center["lat"]), float(center["lon"])))
        except (TypeError, ValueError):
            pass
    return pts


def _zoom_for(pts, width, height):
    if len(pts) < 2:
        return DEFAULT_ZOOM
    for zoom in range(MAX_ZOOM, MIN_ZOOM - 1, -1):
        xy = [_world(lat, lon, zoom) for lat, lon in pts]
        span_x = max(p[0] for p in xy) - min(p[0] for p in xy)
        span_y = max(p[1] for p in xy) - min(p[1] for p in xy)
        if span_x <= width - 2 * PAD and span_y <= height - 2 * PAD:
            return zoom
    return MIN_ZOOM


def _projector(pts, zoom, width, height):
    """Return (lat/lon -> canvas pixel, canvas left, canvas top)."""
    xy = [_world(lat, lon, zoom) for lat, lon in pts]
    left = (min(p[0] for p in xy) + max(p[0] for p in xy)) / 2 - width / 2
    top = (min(p[1] for p in xy) + max(p[1] for p in xy)) / 2 - height / 2

    def px(lat, lon):
        x, y = _world(lat, lon, zoom)
        return x - left, y - top

    return px, left, top


# ----------------------------------------------------------------------
# OpenStreetMap tiles
# ----------------------------------------------------------------------
def _tile_path(z, x, y):
    return TILE_DIR / str(z) / str(x) / f"{y}.png"


def _prune():
    """Keep the on-disk tile cache at a sane size."""
    try:
        files = [p for p in TILE_DIR.rglob("*.png") if p.is_file()]
        if len(files) <= MAX_TILE_FILES:
            return
        files.sort(key=lambda p: p.stat().st_mtime)
        for path in files[: len(files) - MAX_TILE_FILES]:
            try:
                path.unlink()
            except OSError:
                pass
    except OSError:
        pass


def _note_write():
    with _write_lock:
        _writes[0] += 1
        prune = _writes[0] % 64 == 0
    if prune:
        _prune()


def _fetch_tile(z, x, y):
    """(z, x, y, png bytes) from the disk cache or the network, else None."""
    path = _tile_path(z, x, y)
    try:
        if path.is_file() and path.stat().st_size > 0:
            return z, x, y, path.read_bytes()
    except OSError:
        pass
    if not USE_TILES:
        return None

    req = urllib.request.Request(TILE_URL.format(z=z, x=x, y=y),
                                 headers={"User-Agent": TILE_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TILE_TIMEOUT) as resp:
            data = resp.read(262_144)
    except Exception:
        return None
    if not data.startswith(b"\x89PNG"):
        return None
    try:                               # caching is optional: hosted servers (Vercel) have a read-only disk
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)
        _note_write()
    except Exception:
        pass
    return z, x, y, data


def _streets(zoom, left, top, width, height):
    """The OSM street layer as an RGB image, or None when it is unavailable."""
    if not USE_TILES:
        return None
    x0, x1 = int(math.floor(left / 256)), int(math.floor((left + width - 1) / 256))
    y0, y1 = int(math.floor(top / 256)), int(math.floor((top + height - 1) / 256))
    jobs = [(zoom, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    if not jobs or any(x < 0 or y < 0 or x >= 2 ** zoom or y >= 2 ** zoom for _, x, y in jobs):
        return None

    got = {}
    with ThreadPoolExecutor(max_workers=min(TILE_WORKERS, len(jobs))) as pool:
        for res in pool.map(lambda t: _fetch_tile(*t), jobs):
            if res:
                got[(res[0], res[1], res[2])] = res[3]
    if not got:
        return None                    # no tiles at all: draw without streets
    # a few missing tiles only leave plain land there; the rest of the streets are still drawn

    img = Image.new("RGB", (width, height), LAND)
    try:
        for (z, x, y), blob in got.items():
            tile = Image.open(io.BytesIO(blob)).convert("RGB")
            if tile.size != (256, 256):
                tile = tile.resize((256, 256))
            img.paste(tile, (int(x * 256 - left), int(y * 256 - top)))
    except Exception:
        log.warning("could not assemble map tiles", exc_info=True)
        return None
    return img


# ----------------------------------------------------------------------
# The city's own layers (flood / landslide / boundary / faults)
# ----------------------------------------------------------------------
def _layer(name):
    path = settings.LAYERS_DIR / f"{name}.json"
    try:
        stamp = path.stat().st_mtime_ns
    except OSError:
        return None
    hit = _layers.get(name)
    if hit and hit[0] == stamp:
        return hit[1]
    try:
        doc = json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return None
    _layers[name] = (stamp, doc)
    return doc


def _features(node):
    kind = (node or {}).get("type")
    if kind == "FeatureCollection":
        return [f for f in node.get("features") or [] if isinstance(f, dict)]
    if kind == "Feature":
        return [node]
    return [{"type": "Feature", "geometry": node, "properties": {}}]


def _polygons(geom):
    kind = (geom or {}).get("type")
    if kind == "MultiPolygon":
        for poly in geom.get("coordinates") or []:
            if poly:
                yield poly
    elif kind == "Polygon":
        if geom.get("coordinates"):
            yield geom["coordinates"]


def _shapes(name):
    """[(properties, exterior ring in lon/lat)] for flood, landslide or boundary."""
    doc = _layer(name)
    if not doc:
        return []
    out = []
    for feature in _features(doc):
        props = feature.get("properties") or {}
        for poly in _polygons(feature.get("geometry")):
            ring = poly[0]
            if len(ring) > 2:
                out.append((props, ring))
    return out


def _fault_points():
    doc = _layer("faults")
    if not doc:
        return []
    pts = []
    for feature in _features(doc):
        geom = feature.get("geometry") or {}
        kind = geom.get("type")
        if kind == "MultiPoint":
            pts += [(p[1], p[0]) for p in geom.get("coordinates") or [] if len(p) >= 2]
        elif kind == "Point":
            p = geom.get("coordinates") or []
            if len(p) >= 2:
                pts.append((p[1], p[0]))
        elif kind == "LineString":
            pts += [(p[1], p[0]) for p in geom.get("coordinates") or [] if len(p) >= 2]
        elif kind == "MultiLineString":
            for line in geom.get("coordinates") or []:
                pts += [(p[1], p[0]) for p in line if len(p) >= 2]
    return pts


def _project_ring(ring, px):
    out = []
    for point in ring:
        try:
            out.append(px(float(point[1]), float(point[0])))
        except (TypeError, ValueError, IndexError):
            continue
    return out


def _project_line(line, px):
    out = []
    for point in line or []:
        try:
            out.append(px(float(point[0]), float(point[1])))
        except (TypeError, ValueError, IndexError):
            continue
    return out


def _visible(points, width, height):
    if not points:
        return False
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return max(xs) > -40 and min(xs) < width + 40 and max(ys) > -40 and min(ys) < height + 40


def _dashed(draw, pts, fill, width=2, dash=9, gap=6):
    on, left = True, dash
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        seg = math.hypot(x2 - x1, y2 - y1)
        if seg <= 0:
            continue
        travelled = 0.0
        while travelled < seg:
            step = min(left, seg - travelled)
            if on:
                draw.line([
                    (x1 + (x2 - x1) * travelled / seg,
                     y1 + (y2 - y1) * travelled / seg),
                    (x1 + (x2 - x1) * (travelled + step) / seg,
                     y1 + (y2 - y1) * (travelled + step) / seg),
                ], fill=fill, width=width)
            travelled += step
            left -= step
            if left <= 0:
                on = not on
                left = dash if on else gap


def _hazards(img, px):
    """Translucent flood and landslide shading, exactly like mapkit.js."""
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    for name, palette in (("flood", FLOOD), ("landslide", SLIDE)):
        for props, ring in _shapes(name):
            try:
                severity = min(max(int(props.get("c") or 1), 1), 3)
            except (TypeError, ValueError):
                severity = 1
            points = _project_ring(ring, px)
            if len(points) < 3 or not _visible(points, img.width, img.height):
                continue
            # mapkit.js: weight 0, fillOpacity = 0.28 + c * 0.1
            alpha = int(255 * (0.28 + severity * 0.1))
            draw.polygon(points, fill=palette[severity - 1] + (alpha,))
    return Image.alpha_composite(img, overlay)


def _boundary(img, px):
    """The dashed city outline (mapkit.js: #5f7083, weight 1.5, dash 4 4)."""
    draw = ImageDraw.Draw(img)
    for _, ring in _shapes("boundary"):
        points = _project_ring(ring, px)
        if len(points) >= 2 and _visible(points, img.width, img.height):
            _dashed(draw, points, BOUNDARY + (255,), width=3, dash=8, gap=8)


def _faults(img, px):
    """Tiny red dots, like the circleMarkers on the hazard map page."""
    draw = ImageDraw.Draw(img)
    for lat, lon in _fault_points():
        x, y = px(lat, lon)
        if -4 <= x <= img.width + 4 and -4 <= y <= img.height + 4:
            draw.ellipse([x - 3, y - 3, x + 3, y + 3], fill=FAULT + (230,))


# ----------------------------------------------------------------------
# Routes, pins and labels
# ----------------------------------------------------------------------
def _line_points(route, px):
    pts = []
    for p in (route or {}).get("geometry") or []:
        try:
            pts.append(px(float(p[0]), float(p[1])))
        except (TypeError, ValueError, IndexError):
            continue
    return pts


def _routes(img, px, origin, best, alt_routes):
    """Alternative routes first (grey, dashed), then the selected one."""
    draw = ImageDraw.Draw(img)
    for route in alt_routes or []:
        if best and route is best:
            continue
        pts = _line_points(route, px)
        if len(pts) >= 2:
            _dashed(draw, pts, ROUTE_ALT + (154,), width=int(3 * S), dash=int(7 * S), gap=int(7 * S))

    pts = _line_points(best, px)
    center = (best or {}).get("center") or {}
    if len(pts) < 2 and center.get("lat") is not None and center.get("lon") is not None:
        pts = [px(float(origin[0]), float(origin[1])),
               px(float(center["lat"]), float(center["lon"]))]
    if len(pts) < 2:
        return

    estimated = (best or {}).get("geometry_type") != "road"
    draw.line(pts, fill=(255, 255, 255, 230), width=int(8 * S), joint="curve")
    if estimated:
        _dashed(draw, pts, ROUTE + (242,), width=int(4.5 * S),
                dash=int(7 * S), gap=int(7 * S))
    else:
        draw.line(pts, fill=ROUTE + (242,), width=int(4.5 * S), joint="curve")


def _you(img, xy):
    """The website's `.you` dot: red centre, white border, soft red halo."""
    x, y = xy
    draw = ImageDraw.Draw(img)
    for radius, color in ((18 * S, START + (64,)), (12 * S, (255, 255, 255, 255)),
                          (9 * S, START + (255,))):
        draw.ellipse([x - radius, y - radius, x + radius, y + radius], fill=color)


def _house(draw, cx, cy, size, cut):
    """The white home glyph inside a center pin."""
    h = size / 2.0
    draw.polygon([(cx, cy - h), (cx + h * 1.15, cy + h * 0.1), (cx - h * 1.15, cy + h * 0.1)],
                 fill=(255, 255, 255, 255))
    draw.rectangle([cx - h * 0.78, cy + h * 0.05, cx + h * 0.78, cy + h], fill=(255, 255, 255, 255))
    draw.rectangle([cx - h * 0.24, cy + h * 0.45, cx + h * 0.24, cy + h], fill=cut)


def _pin(img, xy, color, recommended):
    """The website's `.pin`: status colour, white border, green halo if recommended."""
    x, y = xy
    draw = ImageDraw.Draw(img)
    if recommended:
        r = 20 * S
        draw.ellipse([x - r, y - r, x + r, y + r], fill=OPEN + (89,))   # rgb(35 118 96 / 35%)
    r = 16 * S
    draw.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, 255))
    r = 13 * S
    draw.ellipse([x - r, y - r, x + r, y + r], fill=color + (255,))
    _house(draw, x, y - 1 * S, 13 * S, color + (255,))


def _center_color(status):
    return {"open": OPEN, "full": FULL, "unavailable": CLOSED}.get(status or "", OTHER)


def _font(size):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:                 # older Pillow
        return ImageFont.load_default()


def _bold(size):
    for name in ("arialbd.ttf", "segoeuib.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return _font(size)


def _fit(draw, text, font, max_width):
    text = str(text)
    if draw.textlength(text, font=font) <= max_width:
        return text
    while text and draw.textlength(text + "...", font=font) > max_width:
        text = text[:-1]
    return text + "..."


def _tag(draw, xy, parts, width, height, align="left", paint=True):
    """A `.maptag` label: white rounded box, soft shadow, navy text.

    parts is [(text, font, colour), ...] - one entry per line. With paint=False
    the box is measured only, so a label can be placed relative to its size.
    """
    parts = [(str(t), f, c) for t, f, c in parts if str(t).strip()]
    if not parts:
        return None
    widths = [draw.textlength(t, font=font) for t, font, _ in parts]
    line_h = max(font.getmetrics()[0] + font.getmetrics()[1] for _, font, _ in parts) + 3
    pad_x, pad_y = 11, 8
    box_w = int(max(widths) + 2 * pad_x)
    box_h = int(line_h * len(parts) + 2 * pad_y - 3)
    x, y = int(xy[0]), int(xy[1])
    if align == "center":
        x -= box_w // 2
    elif align == "right":
        x -= box_w
    x = max(6, min(x, width - box_w - 6))
    y = max(6, min(y, height - box_h - 6))

    if paint:
        draw.rounded_rectangle([x + 2, y + 4, x + box_w + 2, y + box_h + 4],
                               radius=11, fill=NAVY + (46,))              # --shadow
        draw.rounded_rectangle([x, y, x + box_w, y + box_h], radius=11,
                               fill=(255, 255, 255, 255))
        ty = y + pad_y
        for text, font, color in parts:
            draw.text((x + pad_x, ty), text, font=font, fill=color + (255,))
            ty += line_h
    return x, y, box_w, box_h


def _north(img, width, height):
    """The circular north arrow, top right, like the reference map."""
    draw = ImageDraw.Draw(img)
    nx, ny = width - 58, 58
    draw.ellipse([nx - 30, ny - 30, nx + 30, ny + 30],
                 fill=(255, 255, 255, 235), outline=(205, 210, 206), width=2)
    draw.polygon([(nx, ny - 17), (nx - 8, ny + 7), (nx, ny + 2)], fill=NAVY + (255,))
    draw.polygon([(nx, ny - 17), (nx + 8, ny + 7), (nx, ny + 2)], fill=(150, 160, 172, 255))
    font = _font(16)
    text = "N"
    draw.text((nx - draw.textlength(text, font=font) / 2, ny + 9), text,
              font=font, fill=NAVY + (255,))


def _legend_box(img, origin, zoom, width, height):
    """The legend box with the scale bar, bottom left, like the reference map."""
    draw = ImageDraw.Draw(img)
    font = _font(18)
    rows = [("Flood-prone", FLOOD[1]), ("Landslide-prone", SLIDE[1])]
    pad, row_h, scale_h = 14, 26, 42
    box_w = 252
    box_h = pad + len(rows) * row_h + scale_h
    bx, by = 18, height - box_h - 18
    draw.rounded_rectangle([bx, by, bx + box_w, by + box_h], radius=10,
                           fill=(255, 255, 255, 238), outline=(205, 210, 206), width=2)
    ty = by + pad
    for label, colour in rows:
        draw.rectangle([bx + 14, ty + 3, bx + 38, ty + 21], fill=colour + (255,))
        draw.text((bx + 48, ty + 1), label, font=font, fill=SLATE + (255,))
        ty += row_h

    metres_per_px = 156543.03392 * math.cos(math.radians(float(origin[0]))) / (2 ** zoom)
    metres = 10
    for candidate in (5000, 2000, 1000, 500, 200, 100, 50, 20, 10):
        if candidate / metres_per_px <= 150:
            metres = candidate
            break
    bar = max(metres / metres_per_px, 30)
    x0, sy = bx + 14, ty + 16
    draw.line([x0, sy, x0 + bar, sy], fill=NAVY + (255,), width=4)
    draw.line([x0, sy - 7, x0, sy + 7], fill=NAVY + (255,), width=4)
    draw.line([x0 + bar, sy - 7, x0 + bar, sy + 7], fill=NAVY + (255,), width=4)
    label = f"{metres / 1000:g} km" if metres >= 1000 else f"{metres:g} m"
    draw.text((x0 + bar + 12, sy - 11), label, font=font, fill=NAVY + (255,))


def _labels(img, px, origin, best, width, height):
    """Title tag, marker tooltips and the OpenStreetMap attribution."""
    draw = ImageDraw.Draw(img)
    center = (best or {}).get("center") or {}
    geom = (best or {}).get("geometry") or []
    start = px(float(geom[0][0]), float(geom[0][1])) if geom else px(float(origin[0]), float(origin[1]))
    end = None
    if len(geom) >= 2:
        try:
            end = px(float(geom[-1][0]), float(geom[-1][1]))
        except (TypeError, ValueError, IndexError):
            end = None
    elif center.get("lat") is not None and center.get("lon") is not None:
        end = px(float(center["lat"]), float(center["lon"]))

    # Title chip, styled like a .maptag
    title = [("Evacuation route", _bold(23), NAVY)]
    try:
        title.append((f"{float((best or {}).get('duration_min') or 0):.0f} min walk  ·  "
                      f"{float((best or {}).get('distance_km') or 0):.1f} km", _font(20), SLATE))
    except (TypeError, ValueError):
        pass
    _tag(draw, (18, 18), title, width, height)

    # "Your location" tooltip, below the red dot (mapkit: direction bottom)
    name_font, small = _bold(21), _font(19)
    if start:
        label = _fit(draw, "Your location", name_font, width * 0.5)
        parts = [(label, name_font, NAVY)]
        box = _tag(draw, (0, 0), parts, width, height, align="center", paint=False)
        if box:
            _tag(draw, (start[0], start[1] + 11 * S), parts, width, height, align="center")

    # Center tooltip, above the pin (mapkit: <b>name</b><br>spaces shown)
    if end:
        name = _fit(draw, center.get("name") or "Evacuation center", name_font, width * 0.45)
        spaces = center.get("spaces")
        if str(center.get("status") or "open") == "open" and spaces is not None:
            detail = f"{spaces} spaces shown"
        else:
            detail = str(center.get("status") or "unknown").upper()
        detail = _fit(draw, detail, small, width * 0.45)
        parts = [(name, name_font, NAVY), (detail, small, SLATE)]
        box = _tag(draw, (0, 0), parts, width, height, align="center", paint=False)
        if box:
            _tag(draw, (end[0], end[1] - 12 * S - box[3]), parts, width, height, align="center")

    # Leaflet attribution, required by OSM's tile policy
    text = "© OpenStreetMap contributors"
    font = _font(18)
    tw = int(draw.textlength(text, font=font))
    bx, by = width - tw - 30, height - 40
    draw.rounded_rectangle([bx, by, bx + tw + 18, by + 28], radius=5,
                           fill=(255, 255, 255, 204))
    draw.text((bx + 9, by + 5), text, font=font, fill=(51, 51, 51, 255))


# ----------------------------------------------------------------------
# Entry point
# ----------------------------------------------------------------------
def render(origin, best=None, alt_routes=None, width=W, height=H):
    """JPEG bytes for the map, or None if it could not be drawn."""
    try:
        pts = _points(origin, best)
        zoom = _zoom_for(pts, width, height)
        px, left, top = _projector(pts, zoom, width, height)

        streets = _streets(zoom, left, top, width, height)
        img = (streets.convert("RGBA") if streets is not None
               else Image.new("RGBA", (width, height), MAPBG + (255,)))
        img = _hazards(img, px)

        # Everything with transparency goes on one overlay, then composites once,
        # so halos, shadows and dashes keep their alpha on paper.
        ov = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        _boundary(ov, px)
        _faults(ov, px)
        _routes(ov, px, origin, best, alt_routes)
        _north(ov, width, height)
        _legend_box(ov, origin, zoom, width, height)
        _you(ov, px(float(origin[0]), float(origin[1])))
        end = _line_points(best, px)
        center = (best or {}).get("center") or {}
        if len(end) >= 2:
            _pin(ov, end[-1], _center_color(center.get("status")), bool((best or {}).get("recommended")))
        elif center.get("lat") is not None and center.get("lon") is not None:
            _pin(ov, px(float(center["lat"]), float(center["lon"])),
                 _center_color(center.get("status")), bool((best or {}).get("recommended")))
        _labels(ov, px, origin, best, width, height)
        img = Image.alpha_composite(img, ov)

        out = io.BytesIO()
        img.convert("RGB").save(out, "JPEG", quality=90, optimize=True)
        return out.getvalue()
    except Exception:
        log.warning("plan map failed", exc_info=True)
        return None

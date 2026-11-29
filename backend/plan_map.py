"""Render the static hazard map used by the evacuation-plan PDF.

The picture is drawn entirely from the same local hazard layers as the hazard
map page: the city boundary, flood and landslide shading, active faults, the
walking route, and start / evacuation-center markers. No map tiles or network
requests are used, so the plan works offline and always uses the same data.

The legend, scale bar and north arrow make the map readable on paper.
"""
import io
import json
import logging
import math

from PIL import Image, ImageDraw, ImageFont

import settings

log = logging.getLogger(__name__)

W, H = 1400, 1000                # rendered pixels; printed across A4 at ~200 dpi
MIN_ZOOM, MAX_ZOOM = 13, 17
DEFAULT_ZOOM = 14                # used when there is no route to frame
PAD = 110                        # pixels kept free around the route

# Same palette as frontend/assets/js/mapkit.js.
FLOOD = ((158, 197, 234), (79, 143, 208), (31, 90, 166))
SLIDE = ((240, 207, 138), (215, 155, 59), (168, 99, 26))
BOUNDARY = (95, 112, 131)
FAULT = (211, 47, 47)
ROUTE = (211, 47, 47)
START = (35, 118, 96)
CENTER = (122, 23, 23)
INK = (11, 37, 69)
MUTED = (95, 112, 131)
PAPER = (246, 243, 237)
CITY = (237, 242, 236)

_layers = {}                     # name -> (file stamp, parsed data)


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


def _city(img, px):
    """Fill and outline the city boundary so the map has context."""
    draw = ImageDraw.Draw(img)
    drawn = False
    for _, ring in _shapes("boundary"):
        points = _project_ring(ring, px)
        if len(points) >= 3:
            draw.polygon(points, fill=CITY + (255,))
            drawn = True
    for _, ring in _shapes("boundary"):
        points = _project_ring(ring, px)
        if len(points) >= 2 and _visible(points, img.width, img.height):
            _dashed(draw, points, BOUNDARY, width=3)
    return drawn


def _hazards(img, px):
    """Translucent flood and landslide shading. Returns the kinds actually drawn."""
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    drawn = []
    for name, palette in (("flood", FLOOD), ("landslide", SLIDE)):
        used = False
        for props, ring in _shapes(name):
            try:
                severity = min(max(int(props.get("c") or 1), 1), 3)
            except (TypeError, ValueError):
                severity = 1
            points = _project_ring(ring, px)
            if len(points) < 3 or not _visible(points, img.width, img.height):
                continue
            # Match mapkit.js: fillOpacity = 0.28 + severity * 0.1
            alpha = int(255 * (0.28 + severity * 0.1))
            draw.polygon(points, fill=palette[severity - 1] + (alpha,))
            used = True
        if used:
            drawn.append(name)
    return Image.alpha_composite(img, overlay), drawn


def _faults(img, px):
    """Small red dots, like the fault markers on the hazard map page."""
    draw = ImageDraw.Draw(img)
    drawn = False
    for lat, lon in _fault_points():
        x, y = px(lat, lon)
        if -4 <= x <= img.width + 4 and -4 <= y <= img.height + 4:
            draw.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(255, 255, 255))
            draw.ellipse([x - 2, y - 2, x + 2, y + 2], fill=FAULT)
            drawn = True
    return drawn


# ----------------------------------------------------------------------
# Route and labels
# ----------------------------------------------------------------------
def _route(img, px, origin, best):
    """Draw the route line, start marker and center marker."""
    draw = ImageDraw.Draw(img)
    geom = (best or {}).get("geometry") or []
    pts = []
    for p in geom:
        try:
            pts.append(px(float(p[0]), float(p[1])))
        except (TypeError, ValueError, IndexError):
            continue

    center = (best or {}).get("center") or {}
    if len(pts) < 2 and center.get("lat") is not None and center.get("lon") is not None:
        pts = [px(float(origin[0]), float(origin[1])),
               px(float(center["lat"]), float(center["lon"]))]

    if len(pts) >= 2:
        draw.line(pts, fill=(255, 255, 255), width=16, joint="curve")
        draw.line(pts, fill=ROUTE, width=9, joint="curve")

    start = pts[0] if pts else px(float(origin[0]), float(origin[1]))
    end = pts[-1] if len(pts) >= 2 else None
    for point, color, size in ((start, START, 10), (end, CENTER, 12)):
        if point is None:
            continue
        x, y = point
        r = size + 5
        draw.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255),
                     outline=(186, 192, 188), width=2)
        draw.ellipse([x - size, y - size, x + size, y + size], fill=color)
    return start, end


def _font(size):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:                 # older Pillow
        return ImageFont.load_default()


def _fit(draw, text, font, max_width):
    text = str(text)
    if draw.textlength(text, font=font) <= max_width:
        return text
    while text and draw.textlength(text + "...", font=font) > max_width:
        text = text[:-1]
    return text + "..."


def _chip(draw, xy, lines, font, width, height, fg=INK, pad=8, gap=2, draw_box=True):
    lines = [str(line) for line in lines if str(line).strip()]
    if not lines:
        return None
    widths = [draw.textlength(line, font=font) for line in lines]
    asc, desc = font.getmetrics()
    line_h = asc + desc + gap
    box_w = int(max(widths) + 2 * pad)
    box_h = int(line_h * len(lines) + 2 * pad - gap)
    x = max(4, min(int(xy[0]), width - box_w - 4))
    y = max(4, min(int(xy[1]), height - box_h - 4))
    if draw_box:
        draw.rounded_rectangle([x, y, x + box_w, y + box_h], radius=6,
                               fill=(255, 255, 255), outline=(205, 210, 206), width=2)
        for i, line in enumerate(lines):
            draw.text((x + pad, y + pad + i * line_h), line, font=font, fill=fg)
    return x, y, box_w, box_h


def _decorate(img, px, used, faults, city, origin, best, zoom, width, height):
    """Draw title, markers' labels, legend, north arrow, scale bar and note."""
    draw = ImageDraw.Draw(img)
    label_font = _font(24)
    small = _font(20)
    tiny = _font(16)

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

    name = str(center.get("name") or "Evacuation center")
    duration = (best or {}).get("duration_min")
    distance = (best or {}).get("distance_km")
    title = ["Evacuation route", f"to {_fit(draw, name, label_font, 560)}"]
    if duration is not None and distance is not None:
        title.append(f"{float(duration):.0f} min walk  ·  {float(distance):.1f} km")
    _chip(draw, (18, 18), title, label_font, width, height, fg=INK)

    # Marker labels, kept inside the canvas and away from each other where possible.
    if start:
        _chip(draw, (start[0] + 24, start[1] - 18), ["You start"], small, width, height, fg=START)
    if end:
        lines = ["Evacuation center", _fit(draw, name, small, 360)]
        box = _chip(draw, (0, 0), lines, small, width, height, fg=CENTER, draw_box=False)
        if box:
            box_w, box_h = box[2], box[3]
            x = end[0] - box_w - 24 if end[0] > width * 0.55 else end[0] + 24
            y = end[1] - box_h - 16
            _chip(draw, (x, y), lines, small, width, height, fg=CENTER)

    # North arrow
    nx, ny = width - 62, 62
    draw.ellipse([nx - 32, ny - 32, nx + 32, ny + 32], fill=(255, 255, 255),
                 outline=(205, 210, 206), width=2)
    draw.polygon([(nx, ny - 19), (nx - 9, ny + 8), (nx, ny + 2)], fill=INK)
    draw.polygon([(nx, ny - 19), (nx + 9, ny + 8), (nx, ny + 2)], fill=(150, 160, 172))
    draw.text((nx - 6, ny + 10), "N", font=tiny, fill=INK)

    # Legend and scale bar
    rows = [("route", "Walking route"), ("start", "You start"), ("center", "Evacuation center")]
    if "flood" in used:
        rows.append(("flood", "Flood-prone area"))
    if "landslide" in used:
        rows.append(("slide", "Landslide-prone area"))
    if faults:
        rows.append(("fault", "Active fault"))
    if city:
        rows.append(("boundary", "City boundary"))
    box_w, row_h = 300, 27
    box_h = 20 + len(rows) * row_h + 44
    bx, by = 20, height - box_h - 20
    draw.rounded_rectangle([bx, by, bx + box_w, by + box_h], radius=8,
                           fill=(255, 255, 255), outline=(205, 210, 206), width=2)
    ty = by + 14
    for kind, text in rows:
        if kind == "route":
            draw.line([bx + 16, ty + 9, bx + 44, ty + 9], fill=ROUTE, width=6)
        elif kind == "start":
            draw.ellipse([bx + 23, ty + 2, bx + 37, ty + 16], fill=START)
        elif kind == "center":
            draw.ellipse([bx + 22, ty + 1, bx + 38, ty + 17], fill=CENTER)
        elif kind == "flood":
            draw.rectangle([bx + 18, ty + 2, bx + 42, ty + 16], fill=FLOOD[1])
        elif kind == "slide":
            draw.rectangle([bx + 18, ty + 2, bx + 42, ty + 16], fill=SLIDE[1])
        elif kind == "fault":
            draw.ellipse([bx + 24, ty + 3, bx + 34, ty + 13], fill=FAULT)
        else:
            _dashed(draw, [(bx + 16, ty + 9), (bx + 44, ty + 9)], BOUNDARY, width=3)
        draw.text((bx + 54, ty), text, font=tiny, fill=MUTED)
        ty += row_h

    lat0 = float(origin[0])
    metres_per_px = 156543.03392 * math.cos(math.radians(lat0)) / (2 ** zoom)
    metres = 5000
    for candidate in (5000, 2000, 1000, 500, 200, 100, 50):
        if candidate / metres_per_px <= 180:
            metres = candidate
            break
    bar_px = max(metres / metres_per_px, 40)
    text = f"{metres / 1000:g} km" if metres >= 1000 else f"{metres:g} m"
    sy = by + box_h - 38
    draw.line([bx + 18, sy, bx + 18 + bar_px, sy], fill=INK, width=4)
    draw.line([bx + 18, sy - 7, bx + 18, sy + 7], fill=INK, width=4)
    draw.line([bx + 18 + bar_px, sy - 7, bx + 18 + bar_px, sy + 7], fill=INK, width=4)
    draw.text((bx + 30 + bar_px, sy - 12), text, font=tiny, fill=INK)

    # Source note. No tiles are used, so no OpenStreetMap attribution is needed.
    note = "Static hazard map  ·  Lilikas na ga?"
    w = int(draw.textlength(note, font=tiny) + 22)
    draw.rounded_rectangle([width - w - 20, height - 54, width - 20, height - 20], radius=6,
                           fill=(255, 255, 255), outline=(205, 210, 206), width=2)
    draw.text((width - w - 9, height - 45), note, font=tiny, fill=MUTED)


# ----------------------------------------------------------------------
# Entry point
# ----------------------------------------------------------------------
def render(origin, best=None, width=W, height=H):
    """JPEG bytes for the static hazard map, or None if it could not be drawn."""
    try:
        pts = _points(origin, best)
        zoom = _zoom_for(pts, width, height)
        px, _, _ = _projector(pts, zoom, width, height)

        img = Image.new("RGBA", (width, height), PAPER + (255,))
        city = _city(img, px)
        img, used = _hazards(img, px)
        faults = _faults(img, px)
        _route(img, px, origin, best)
        _decorate(img, px, used, faults, city, origin, best, zoom, width, height)

        out = io.BytesIO()
        img.convert("RGB").save(out, "JPEG", quality=88, optimize=True)
        return out.getvalue()
    except Exception:
        log.warning("static hazard map failed", exc_info=True)
        return None

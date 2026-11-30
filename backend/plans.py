"""Download the household evacuation plan as a PDF.

The two-page PDF combines the recommended evacuation center, a map that
matches the hazard map page (streets, hazard shading, route and center pins),
the household checklist, why this center, emergency numbers and notes. It is
generated on demand and never stored on disk.

Route:
    GET /api/plan.pdf?lat=&lon=&label=
        Without coordinates the saved area of the signed-in account is used;
        otherwise the Batangas City centre. Sign-in is optional: a guest can
        still download a plan for the place selected on the website.
"""
import io
import logging
import os
import threading
import time
from datetime import datetime, timedelta, timezone

from flask import jsonify, request, send_file

import auth
import centers
import routing

log = logging.getLogger(__name__)

PHT = timezone(timedelta(hours=8))
PH_BOX = (4.0, 22.0, 116.0, 128.0)       # lat_min, lat_max, lon_min, lon_max
DEFAULT_ORIGIN = (13.7565, 121.0583, "Batangas City")
PDF_TTL = 120                             # seconds; the same place/user gets the cached document
MAP_TTL = 900                             # seconds; the same place/center reuses the rendered map

_lock = threading.Lock()
_pdfs = {}                                # key -> (time, PDF bytes)
_maps = {}                                # key -> (time, map image bytes)


def _valid(lat, lon):
    lo_lat, hi_lat, lo_lon, hi_lon = PH_BOX
    return lo_lat <= lat <= hi_lat and lo_lon <= lon <= hi_lon


def _best(plan):
    routes = (plan or {}).get("routes") or []
    return next((r for r in routes if r.get("recommended")), routes[0] if routes else None)


def _origin_for(payload, user):
    """(lat, lon, label) from the request, else the account's saved area, else the city centre."""
    prefs = (user or {}).get("preferences") or {}
    lat, lon, label = payload.get("lat"), payload.get("lon"), payload.get("label")
    try:
        lat, lon = float(lat), float(lon)
        if not _valid(lat, lon):
            raise ValueError
        label = label or prefs.get("barangay")
    except (TypeError, ValueError):
        lat, lon = prefs.get("lat"), prefs.get("lon")
        label = label or prefs.get("barangay")
        try:
            lat, lon = float(lat), float(lon)
            if not _valid(lat, lon):
                raise ValueError
        except (TypeError, ValueError):
            return DEFAULT_ORIGIN

    label = " ".join(str(label or "").split())[:80] or f"{lat:.4f}, {lon:.4f}"
    return round(lat, 5), round(lon, 5), label


def _map_for(lat, lon, label, best, routes):
    """Render the map once per place/center, then reuse it for a few minutes."""
    center = (best or {}).get("center") or {}
    key = (round(lat, 4), round(lon, 4), center.get("id"), center.get("lat"), center.get("lon"))
    now = time.time()
    with _lock:
        hit = _maps.get(key)
        if hit and now - hit[0] < MAP_TTL:
            return hit[1]

    try:
        import plan_map
    except ImportError as exc:              # Pillow is missing
        raise RuntimeError("Map rendering is not installed on the server. Run: pip install Pillow") from exc

    image = plan_map.render((lat, lon, label), best, routes)
    if image:
        with _lock:
            if len(_maps) > 32:
                _maps.clear()
            _maps[key] = (now, image)
    return image


def make_pdf(user, lat, lon, label, checklist=None):
    """Build the PDF for a starting point. Also returns the routing plan."""
    try:
        snapshot = centers.snapshot()
    except Exception:
        log.exception("could not read evacuation centers for the PDF")
        snapshot = []
    try:
        plan = routing.plan((lat, lon), "walking", snapshot)
    except Exception:
        log.exception("could not plan a route for the PDF")
        plan = {"routes": [], "message": "A route could not be planned right now."}

    best = _best(plan)
    routes = (plan or {}).get("routes") or []
    if checklist is None:
        checklist = ((user or {}).get("preferences") or {}).get("checklist") or []
    map_image = _map_for(lat, lon, label, best, routes)

    try:
        import plan_pdf
    except ImportError as exc:              # fpdf2 is missing
        raise RuntimeError("PDF generation is not installed on the server. Run: pip install fpdf2") from exc

    data = plan_pdf.build(user=user, origin=(lat, lon, label), plan=plan,
                          map_image=map_image, checklist_ids=checklist,
                          generated=datetime.now(PHT))
    return data, plan


def _filename():
    return f"lilikas-evacuation-plan-{datetime.now(PHT):%Y%m%d}.pdf"


def init_app(app):
    @app.get("/api/plan.pdf")
    def api_plan_pdf():
        user = auth.current_user()
        lat, lon, label = _origin_for(request.args, user)
        raw = request.args.get("checklist")
        if raw is None:
            checklist = tuple(((user or {}).get("preferences") or {}).get("checklist") or [])
        else:
            checklist = tuple(c for c in raw.split(",") if c in auth.CHECKLIST_IDS)
        key = (round(lat, 5), round(lon, 5), (user or {}).get("id"), checklist)

        now = time.time()
        with _lock:
            hit = _pdfs.get(key)
            if hit and now - hit[0] < PDF_TTL:
                data = hit[1]
            else:
                data = None
        if data is None:
            try:
                data, _plan = make_pdf(user, lat, lon, label, checklist)
            except RuntimeError as exc:
                return jsonify(error=str(exc)), 503
            with _lock:
                if len(_pdfs) > 24:
                    _pdfs.clear()
                _pdfs[key] = (now, data)

        resp = send_file(io.BytesIO(data), mimetype="application/pdf", as_attachment=True,
                         download_name=_filename())
        resp.headers["Cache-Control"] = "private, no-store"
        return resp

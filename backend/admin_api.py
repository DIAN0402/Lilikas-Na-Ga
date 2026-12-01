"""Read-mostly routes for the separate admin site (admin/ folder): the Overview numbers, residents by barangay, the
guide library and barangay suggestions. Everything here needs a staff log-in (staff.py).

Residents are only ever shown as counts per barangay: the admin site never lists residents' names or contacts.
"""
import re
import secrets
from collections import Counter
from datetime import datetime, timedelta, timezone

from flask import jsonify, request

import assist
import db
import staff

PHT = timezone(timedelta(hours=8))
CITY = (13.7565, 121.0583)
REVIEW_DAYS = 180                       # a verified guide older than this is "Due for review"
OPEN_REPORT = ("new", "verified", "seen", "responding")
TOPICS = ("Flood", "Landslide", "Typhoon", "Earthquake", "Volcano", "Fire", "Health", "General")


def _now():
    return datetime.now(PHT)


def _when(iso):
    try:
        d = datetime.fromisoformat(iso)
        return d if d.tzinfo else d.replace(tzinfo=PHT)
    except (TypeError, ValueError):
        return None


def barangay_name(raw):
    """"Brgy. Poblacion, Batangas City" -> "Poblacion". '' when unknown."""
    s = str(raw or "").strip()
    s = re.sub(r",?\s*(batangas city|batangas)\s*$", "", s, flags=re.I)
    s = re.sub(r"^(brgy\.?|barangay)\s+", "", s, flags=re.I).strip(" ,")
    if not s or re.fullmatch(r"-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?", s):     # bare coordinates are not a barangay
        return ""
    if re.match(r"(selected place|saved area|your location|your device location|batangas city|pinned spot)\b", s, re.I):
        return ""
    return s[:60]


def _users():
    rows = db.query("SELECT preferences, created FROM users")
    return [(db.loads(r["preferences"], {}) or {}, _when(r["created"])) for r in rows]


def residents_summary():
    users = _users()
    week_ago = _now() - timedelta(days=7)
    by = Counter(barangay_name(p.get("barangay")) or "Not set" for p, _ in users)
    return {
        "total": len(users),
        "new_this_week": sum(1 for _, c in users if c and c >= week_ago),
        "with_location": sum(1 for p, _ in users if p.get("lat") is not None),
        "alerts_on": sum(1 for p, _ in users if p.get("alert_topics")),
        "by_barangay": [{"barangay": b, "count": n} for b, n in by.most_common()],
    }


def reach(kind, barangays):
    """How many signed-up residents an alert would reach: in those barangays (or anywhere, if none are chosen) and
    with that alert topic turned on in their preferences."""
    want = {b.lower() for b in barangays}
    n = 0
    for p, _ in _users():
        if kind not in (p.get("alert_topics") or []):
            continue
        if want and barangay_name(p.get("barangay")).lower() not in want:
            continue
        n += 1
    return n


def _recent_reports(days=7, limit=1000):
    since = (_now() - timedelta(days=days)).isoformat()
    return [assist._report(r) for r in db.query("SELECT * FROM reports WHERE created >= ? ORDER BY created DESC LIMIT ?",
                                                 (since, limit))]


def overview(feed_fn, centers_fn):
    now = _now()
    reports = _recent_reports()
    day_ago, hour_ago = now - timedelta(hours=24), now - timedelta(hours=1)
    today = [r for r in reports if (_when(r.get("created")) or now) >= day_ago]
    try:
        feed = feed_fn()
    except Exception:
        feed = []
    live = [a for a in feed if not a.get("expired")]
    soon = [a for a in live if (_when(a.get("expires")) or now + timedelta(days=9)) <= now + timedelta(hours=6)]
    try:
        cs = centers_fn()
    except Exception:
        cs = []
    open_cs = [c for c in cs if c.get("status") == "open"]
    people = sum(int(c.get("occupied") or 0) for c in cs if c.get("status") in ("open", "full"))
    res = residents_summary()

    watch = {}
    for r in today:
        if r.get("status") not in OPEN_REPORT:
            continue
        b = barangay_name(r.get("barangay")) or "Location only"
        w = watch.setdefault(b, {"barangay": b, "open_reports": 0, "life_in_danger": 0, "types": Counter(), "latest": ""})
        w["open_reports"] += 1
        w["life_in_danger"] += 1 if r.get("life_in_danger") else 0
        w["types"][r.get("report_type") or "other"] += 1
        w["latest"] = max(w["latest"], r.get("created") or "")
    watch_rows = sorted(watch.values(), key=lambda w: (-w["life_in_danger"], -w["open_reports"], w["barangay"]))[:8]
    for w in watch_rows:
        w["types"] = [{"type": t, "count": n} for t, n in w["types"].most_common()]

    return {
        "kpis": {
            "reports_new": sum(1 for r in reports if r.get("status") == "new"),
            "reports_last_hour": sum(1 for r in reports if (_when(r.get("created")) or now) >= hour_ago),
            "reports_today": len(today),
            "life_in_danger_open": sum(1 for r in reports if r.get("life_in_danger") and r.get("status") in OPEN_REPORT),
            "alerts_live": len(live), "alerts_ending_soon": len(soon),
            "centers_open": len(open_cs), "centers_total": len(cs),
            "centers_full": sum(1 for c in cs if c.get("status") == "full"), "people_in_centers": people,
            "residents": res["total"], "residents_week": res["new_this_week"],
        },
        "recent_reports": reports[:5],
        "barangays": watch_rows,
        "generated": now.isoformat(timespec="seconds"),
    }


# ---------------------------------------------------------------- guide library
def guide_status(gd):
    if not gd.get("verified"):
        return "draft"
    rev = _when(gd.get("reviewed"))
    if rev and rev < _now() - timedelta(days=REVIEW_DAYS):
        return "due"
    return "verified"


def guides_view():
    edits = assist.guide_edits(fresh=True)
    file_ids = {g["id"] for g in assist.file_guides()}
    out = []
    for gd in assist.load_guides():
        out.append({**gd, "status": guide_status(gd), "origin": "file" if gd["id"] in file_ids else "staff",
                    "edited": gd["id"] in edits, "picks": assist.PICKS.get(gd["id"], 0)})
    tags = sorted({t for g in assist.file_guides() for t in g.get("tags", [])} |
                  {t for g in out for t in g.get("tags", [])})
    return {"guides": out, "tags": tags, "topics": sorted(set(TOPICS) | {g["topic"] for g in out}),
            "review_days": REVIEW_DAYS}


def _clean_guide(b, old=None):
    """A full guide from the request, starting from the old one when editing. Returns (guide, error)."""
    gd = dict(old or {})
    if old is None or "headline" in b:
        h = re.sub(r"\s+", " ", str(b.get("headline") or "")).strip()
        if not 8 <= len(h) <= 140:
            return None, "Write a headline (8 to 140 characters)."
        gd["headline"] = h
    if old is None or "topic" in b:
        t = str(b.get("topic") or "").strip()[:30]
        if not t:
            return None, "Choose a topic."
        gd["topic"] = t
    if "details" in b:
        raw = b["details"] if isinstance(b["details"], list) else str(b["details"] or "").splitlines()
        gd["details"] = [str(x).strip()[:220] for x in raw if str(x).strip()][:6]
    if "tags" in b:
        raw = b["tags"] if isinstance(b["tags"], list) else str(b["tags"] or "").split(",")
        gd["tags"] = [re.sub(r"[^a-z0-9_]", "", str(x).strip().lower())[:30] for x in raw if str(x).strip()][:12]
    if "requires" in b and isinstance(b["requires"], list):
        gd["requires"] = [str(x)[:30] for x in b["requires"]][:4]
    if "priority" in b:
        try:
            gd["priority"] = max(1, min(9, int(b["priority"])))
        except (TypeError, ValueError):
            return None, "Priority must be a number from 1 to 9."
    if "source" in b:
        gd["source"] = str(b.get("source") or "").strip()[:240]
    gd.setdefault("details", [])
    gd.setdefault("tags", ["always"])
    gd.setdefault("priority", 5)
    gd.setdefault("source", "")
    if not gd["tags"]:
        return None, "Pick at least one situation tag, so Assist knows when to show it."
    return gd, None


def _save_guide(gd, deleted=False):
    with db.tx() as con:
        con.execute("DELETE FROM guide_edits WHERE id = ?", (gd["id"],))
        con.execute("INSERT INTO guide_edits (id, data, deleted, updated) VALUES (?, ?, ?, ?)",
                    (gd["id"], db.dumps(gd), int(deleted), _now().isoformat(timespec="seconds")))
    assist.forget_guide_edits()


def init_app(app, feed_fn, centers_fn, overview_fn):
    @app.get("/api/admin/overview")
    def api_admin_overview():
        return staff.denied() or jsonify(overview(feed_fn, centers_fn))

    @app.get("/api/admin/city-risk")
    def api_admin_city_risk():
        """The same risk card residents see, for the city centre. Slower (it checks rain), so it has its own route."""
        err = staff.denied()
        if err:
            return err
        try:
            d = overview_fn(*CITY)
            return jsonify(risk=d["risk"], rain=d["rain"], evacuation_order=d["evacuation_order"], alert=d["alert"])
        except Exception as exc:
            return jsonify(error=f"Could not work out the city risk right now ({exc.__class__.__name__})."), 503

    @app.get("/api/admin/residents")
    def api_admin_residents():
        return staff.denied() or jsonify(residents_summary())

    @app.get("/api/admin/reach")
    def api_admin_reach():
        err = staff.denied()
        if err:
            return err
        kind = request.args.get("kind", "rain_flood")
        brgys = [barangay_name(b) for b in request.args.get("barangays", "").split(",") if barangay_name(b)]
        return jsonify(residents=reach(kind, brgys), kind=kind, barangays=brgys)

    @app.get("/api/admin/barangays")
    def api_admin_barangays():
        """Barangay names already seen in residents' settings, reports and staff areas (for suggestions)."""
        err = staff.denied()
        if err:
            return err
        names = Counter()
        for p, _ in _users():
            if barangay_name(p.get("barangay")):
                names[barangay_name(p.get("barangay"))] += 1
        for r in _recent_reports(days=90):
            if barangay_name(r.get("barangay")):
                names[barangay_name(r.get("barangay"))] += 1
        for s in staff.list_all():
            if s["area"]:
                names[s["area"]] += 1
        return jsonify(barangays=sorted(names, key=lambda b: (-names[b], b)))

    @app.get("/api/admin/guides")
    def api_admin_guides():
        return staff.denied() or jsonify(guides_view())

    @app.post("/api/admin/guides")
    def api_admin_guide_add():
        err = staff.denied("edit_guides")
        if err:
            return err
        b = request.get_json(silent=True) or {}
        gd, problem = _clean_guide(b)
        if problem:
            return jsonify(error=problem), 400
        gd["id"] = "staff-" + secrets.token_hex(4)
        gd["verified"] = bool(b.get("verified"))
        if gd["verified"]:
            gd["reviewed"], gd["reviewed_by"] = _now().date().isoformat(), staff.name()
        gd["added_by"] = staff.name()
        _save_guide(gd)
        return jsonify(guide={**gd, "status": guide_status(gd), "origin": "staff"}), 201

    @app.put("/api/admin/guides/<gid>")
    def api_admin_guide_edit(gid):
        err = staff.denied("edit_guides")
        if err:
            return err
        old = next((g for g in assist.load_guides() if g["id"] == gid), None)
        if not old:
            return jsonify(error="unknown guide"), 404
        b = request.get_json(silent=True) or {}
        gd, problem = _clean_guide(b, old)
        if problem:
            return jsonify(error=problem), 400
        if "verified" in b:
            gd["verified"] = bool(b["verified"])
            if gd["verified"]:
                gd["reviewed"], gd["reviewed_by"] = _now().date().isoformat(), staff.name()
        gd["edited_by"] = staff.name()
        _save_guide(gd)
        return jsonify(guide={**gd, "status": guide_status(gd)})

    @app.delete("/api/admin/guides/<gid>")
    def api_admin_guide_delete(gid):
        err = staff.denied("edit_guides")
        if err:
            return err
        old = next((g for g in assist.load_guides() if g["id"] == gid), None)
        if not old:
            return jsonify(error="unknown guide"), 404
        _save_guide({**old, "removed_by": staff.name()}, deleted=True)
        return jsonify(removed=gid)

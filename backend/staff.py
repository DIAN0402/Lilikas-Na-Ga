"""Staff accounts for the separate admin site (admin/ folder). Kept apart from resident accounts (auth.py):
their own table, their own log-in route and their own session header, so a resident token can never open admin routes.

    staff           email, name, role, area, can_post_alerts, active, password hash
    staff_sessions  log-in tokens, stored only as a SHA-256 hash

The admin site sends the token in the header  X-Staff-Token: <token>.

Roles
    city_admin      everything, including adding staff and changing roles
    alert_officer   reports, centers, alerts, guide library
    barangay_staff  reports and centers; posts alerts only if can_post_alerts is on
    responder       reports and centers

The first account: when the staff table is empty, the admin site shows "Set up the first admin". That form needs the
ADMIN_KEY the backend prints at startup, so only someone at the server can create it. After that, the key still works
as a backup for scripts and tests (header X-Admin-Key), and it acts as a city admin.
"""
import hashlib
import hmac
import re
import secrets
import time
from datetime import datetime, timedelta, timezone

from flask import g, jsonify, request

import auth
import db

PHT = timezone(timedelta(hours=8))
SESSION_HOURS = 12
REMEMBER_DAYS = 14
ROLES = {"city_admin": "City admin", "alert_officer": "Alert officer",
         "barangay_staff": "Barangay staff", "responder": "Responder"}
PERMISSIONS = {
    "post_alerts": lambda s: s["role"] in ("city_admin", "alert_officer") or s["can_post_alerts"],
    "edit_guides": lambda s: s["role"] in ("city_admin", "alert_officer"),
    "manage_staff": lambda s: s["role"] == "city_admin",
    "settings": lambda s: s["role"] == "city_admin",
}
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,}$", re.I)
KEY_STAFF = {"id": "admin-key", "email": "", "name": "Admin key", "role": "city_admin", "area": "",
             "can_post_alerts": True, "active": True, "last_active": None}

_key_ok = lambda: False     # set by init_app: does this request carry the right ADMIN_KEY?


def _now():
    return datetime.now(PHT).isoformat(timespec="seconds")


def _token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _row(r):
    return r and {"id": r["id"], "email": r["email"], "name": r["name"], "role": r["role"], "area": r["area"] or "",
                  "can_post_alerts": bool(r["can_post_alerts"]), "active": bool(r["active"]),
                  "created": r["created"], "last_active": r["last_active"], "password": r["password"]}


def public(s):
    """What the admin site may see about a staff member (never the password hash)."""
    out = {k: v for k, v in s.items() if k != "password"}
    out["role_label"] = ROLES.get(s["role"], s["role"])
    out["initials"] = "".join(p[0] for p in s["name"].split()[:2]).upper() or "?"
    out["permissions"] = sorted(k for k, ok in PERMISSIONS.items() if ok(s))
    return out


def count():
    r = db.one("SELECT COUNT(*) AS n FROM staff")
    return int(r["n"]) if r else 0


def find_by_email(email):
    return _row(db.one("SELECT * FROM staff WHERE email = ?", (email,)))


def find(sid):
    return _row(db.one("SELECT * FROM staff WHERE id = ?", (sid,)))


def list_all():
    return [_row(r) for r in db.query("SELECT * FROM staff ORDER BY created")]


def create(name, email, role, password, area="", can_post_alerts=False):
    """The new staff member, or None if that email is already used."""
    s = {"id": "s" + secrets.token_hex(5), "email": email, "name": name, "role": role, "area": area,
         "can_post_alerts": bool(can_post_alerts), "active": True, "created": _now(), "last_active": None,
         "password": auth.hash_password(password)}
    try:
        with db.tx() as con:
            con.execute("INSERT INTO staff (id, email, name, role, area, can_post_alerts, active, password, created) "
                        "VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)",
                        (s["id"], email, name, role, area, int(s["can_post_alerts"]), s["password"], s["created"]))
    except db.IntegrityError:
        return None
    return s


def update(sid, fields):
    allowed = {"name", "role", "area", "can_post_alerts", "active", "password"}
    sets = {k: v for k, v in fields.items() if k in allowed}
    if not sets:
        return find(sid)
    with db.tx() as con:
        con.execute("UPDATE staff SET " + ", ".join(f"{k} = ?" for k in sets) + " WHERE id = ?",
                    tuple(int(v) if isinstance(v, bool) else v for v in sets.values()) + (sid,))
        if sets.get("active") is False or "password" in sets:      # signed out everywhere
            con.execute("DELETE FROM staff_sessions WHERE staff_id = ?", (sid,))
    return find(sid)


def start_session(s, remember=False):
    token = secrets.token_urlsafe(32)
    ttl = REMEMBER_DAYS * 86400 if remember else SESSION_HOURS * 3600
    with db.tx() as con:
        con.execute("DELETE FROM staff_sessions WHERE expires < ?", (time.time(),))
        con.execute("INSERT INTO staff_sessions (token_hash, staff_id, expires) VALUES (?, ?, ?)",
                    (_token_hash(token), s["id"], time.time() + ttl))
        con.execute("UPDATE staff SET last_active = ? WHERE id = ?", (_now(), s["id"]))
    return token, ttl


def current():
    """The staff member making this request (cached for the request), the admin-key stand-in, or None."""
    if "staff" in g:
        return g.staff
    s = None
    token = request.headers.get("X-Staff-Token", "").strip()
    if token:
        r = db.one("SELECT st.* FROM staff_sessions ss JOIN staff st ON st.id = ss.staff_id "
                   "WHERE ss.token_hash = ? AND ss.expires > ? AND st.active = 1", (_token_hash(token), time.time()))
        s = _row(r)
        if s:
            last = s["last_active"]
            if not last or (datetime.now(PHT) - datetime.fromisoformat(last)).total_seconds() > 60:
                with db.tx() as con:
                    con.execute("UPDATE staff SET last_active = ? WHERE id = ?", (_now(), s["id"]))
    if s is None and _key_ok():
        s = dict(KEY_STAFF)
    g.staff = s
    return s


def can(perm):
    s = current()
    return bool(s) and PERMISSIONS[perm](s)


def name():
    s = current()
    return s["name"] if s else None


def denied(perm=None):
    """None when the request may go ahead, otherwise the (json, status) to return."""
    s = current()
    if not s:
        return jsonify(error="Please log in to the admin site."), 401
    if perm and not PERMISSIONS[perm](s):
        return jsonify(error="Your role cannot do this. Ask a city admin."), 403
    return None


def _clean(b, creating):
    """Validated fields from a request body, or an error string."""
    out = {}
    if creating or "name" in b:
        nm = re.sub(r"\s+", " ", str(b.get("name") or "")).strip()
        if not 2 <= len(nm) <= 80:
            return "Enter the full name."
        out["name"] = nm
    if creating or "role" in b:
        if b.get("role") not in ROLES:
            return "Choose a role."
        out["role"] = b["role"]
    if "area" in b:
        out["area"] = re.sub(r"^(brgy\.?|barangay)\s+", "", str(b.get("area") or "").strip(), flags=re.I)[:80]
    if "can_post_alerts" in b:
        out["can_post_alerts"] = bool(b["can_post_alerts"])
    if "active" in b:
        out["active"] = bool(b["active"])
    if creating or b.get("password"):
        pw = str(b.get("password") or "")
        if len(pw) < 10:
            return "Use a password with at least 10 characters."
        out["password"] = pw
    return out


def init_app(app, key_ok):
    """key_ok(): True when the request carries the right ADMIN_KEY (app.py owns the key)."""
    global _key_ok
    _key_ok = key_ok

    @app.get("/api/staff/setup")
    def api_staff_setup_needed():
        return jsonify(needed=count() == 0)

    @app.post("/api/staff/setup")
    def api_staff_setup():
        """Create the very first city admin. Only works while there are no staff, and needs the ADMIN_KEY."""
        if count():
            return jsonify(error="The admin site is already set up. Log in instead."), 409
        b = request.get_json(silent=True) or {}
        if not hmac.compare_digest(str(b.get("admin_key") or ""), app.config["LILIKAS_ADMIN_KEY"]):
            return jsonify(error="That setup key is not right. It is printed in the backend window."), 401
        email = str(b.get("email") or "").strip().lower()
        if not EMAIL.match(email):
            return jsonify(error="Enter a valid work email."), 400
        fields = _clean({**b, "role": "city_admin"}, creating=True)
        if isinstance(fields, str):
            return jsonify(error=fields), 400
        s = create(fields["name"], email, "city_admin", fields["password"], can_post_alerts=True)
        token, ttl = start_session(s, False)
        return jsonify(token=token, expires_in=ttl, staff=public(s)), 201

    @app.post("/api/staff/login")
    def api_staff_login():
        ip = "staff:" + (request.remote_addr or "?")
        if auth._too_many_failures(ip, limit=6):
            return jsonify(error="Too many tries. Wait 15 minutes, then try again."), 429
        b = request.get_json(silent=True) or {}
        s = find_by_email(str(b.get("email") or "").strip().lower())
        if not s or not s["active"] or not auth.check_password(str(b.get("password") or ""), s["password"]):
            auth._record_failure(ip)
            return jsonify(error="That email and password do not match a staff account."), 401
        token, ttl = start_session(s, bool(b.get("remember")))
        return jsonify(token=token, expires_in=ttl, staff=public(s))

    @app.post("/api/staff/logout")
    def api_staff_logout():
        token = request.headers.get("X-Staff-Token", "").strip()
        if token:
            with db.tx() as con:
                con.execute("DELETE FROM staff_sessions WHERE token_hash = ?", (_token_hash(token),))
        return jsonify(ok=True)

    @app.get("/api/staff/me")
    def api_staff_me():
        err = denied()
        return err or jsonify(staff=public(current()))

    @app.post("/api/staff/password")
    def api_staff_password():
        err = denied()
        if err:
            return err
        s = current()
        if s["id"] == KEY_STAFF["id"]:
            return jsonify(error="The admin key has no password. Log in with a staff account."), 400
        b = request.get_json(silent=True) or {}
        if not auth.check_password(str(b.get("current") or ""), s["password"]):
            return jsonify(error="Your current password is not right."), 400
        new = str(b.get("new") or "")
        if len(new) < 10:
            return jsonify(error="Use a new password with at least 10 characters."), 400
        update(s["id"], {"password": auth.hash_password(new)})
        token, ttl = start_session(s, False)
        return jsonify(ok=True, token=token, expires_in=ttl)

    @app.get("/api/admin/staff")
    def api_staff_list():
        err = denied()
        return err or jsonify(staff=[public(s) for s in list_all()], roles=ROLES)

    @app.post("/api/admin/staff")
    def api_staff_create():
        err = denied("manage_staff")
        if err:
            return err
        b = request.get_json(silent=True) or {}
        email = str(b.get("email") or "").strip().lower()
        if not EMAIL.match(email):
            return jsonify(error="Enter a valid work email."), 400
        fields = _clean(b, creating=True)
        if isinstance(fields, str):
            return jsonify(error=fields), 400
        s = create(fields["name"], email, fields["role"], fields["password"], fields.get("area", ""),
                   fields.get("can_post_alerts", False))
        if not s:
            return jsonify(error="A staff account with this email already exists."), 409
        return jsonify(staff=public(s)), 201

    @app.put("/api/admin/staff/<sid>")
    def api_staff_update(sid):
        err = denied("manage_staff")
        if err:
            return err
        target = find(sid)
        if not target:
            return jsonify(error="unknown staff member"), 404
        fields = _clean(request.get_json(silent=True) or {}, creating=False)
        if isinstance(fields, str):
            return jsonify(error=fields), 400
        me = current()
        if sid == me["id"] and (fields.get("active") is False or fields.get("role", "city_admin") != "city_admin"):
            return jsonify(error="You cannot remove your own admin access. Ask another city admin."), 400
        if "password" in fields:
            fields["password"] = auth.hash_password(fields["password"])
        return jsonify(staff=public(update(sid, fields)))

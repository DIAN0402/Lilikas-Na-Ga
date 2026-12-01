"""Lilikas Na Ga backend: a JSON API only. The website lives in ../frontend and calls this API over HTTP.

Run from the backend folder:   python app.py      ->  http://127.0.0.1:5000/api/health

Request flow:  browser (frontend/) --HTTP/JSON--> routes registered here --> business logic --> files in data/
               browser (admin/)    --HTTP/JSON--> the same API, staff routes need a staff log-in (staff.py)

Two separate websites use this one API: the resident site (frontend/, port 5173) and the staff admin site (admin/,
port 5174). They share no pages or files; the admin site can only do staff things because the API checks the log-in.
"""
import settings

settings.load_env_file()   # must run before the modules below read their settings
settings.use_certifi()     # trusted certificates for HTTPS calls (macOS python.org Python has none)

import hmac
import os
import secrets

from flask import Flask, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException

import admin_api
import ai_client
import db
import alert_dispatch
import alerts
import assist
import auth
import centers
import hazard
import overview
import plans
import routing
import staff
import stt
import tts
import weather

app = Flask(__name__, static_folder=None)
app.json.sort_keys = False
ADMIN_KEY = os.environ.get("ADMIN_KEY") or secrets.token_urlsafe(6)   # printed at startup if not set
app.config["LILIKAS_ADMIN_KEY"] = ADMIN_KEY
ORIGINS = settings.cors_origins()

@app.route("/api/hello")
def hello():
    return {"messages": "Hello from Flask"}


def key_ok():
    """The request carries the ADMIN_KEY (used to create the first staff account, and by scripts and tests)."""
    return hmac.compare_digest(request.headers.get("X-Admin-Key", ""), ADMIN_KEY)


def need_admin():
    """True when the request is NOT from a logged-in staff member (staff-only routes return 401 then)."""
    return staff.current() is None


# ---- CORS: the frontend runs on its own origin (e.g. http://localhost:5173), so the browser needs these headers.
@app.after_request
def cors(resp):
    origin = (request.headers.get("Origin") or "").rstrip("/")
    if origin and ("*" in ORIGINS or origin in ORIGINS):
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Vary"] = "Origin"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Admin-Key, X-Staff-Token"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
        resp.headers["Access-Control-Max-Age"] = "600"
    return resp


@app.before_request
def preflight():
    if request.method == "OPTIONS":
        return app.make_default_options_response()


@app.errorhandler(HTTPException)
def http_error(exc):
    """Every error is JSON, so the frontend can always show `error`."""
    return jsonify(error=exc.description or exc.name), exc.code


@app.errorhandler(Exception)
def server_error(exc):
    app.logger.exception(exc)
    return jsonify(error="Something went wrong on the server. Please try again."), 500


@app.get("/")
def root():
    return jsonify(name="Lilikas Na Ga API", health="/api/health",
                   note="This is the backend. Open the website from the frontend folder (see README).")


@app.get("/api/health")
def api_health():
    return jsonify(ok=True, ai=ai_client.describe(), database=db.describe()["kind"], alerts={"earthquakes": alerts.QUAKE_STATUS,
                                                             "storms": alerts.STORM_STATUS})


@app.get("/layers/<path:name>")
def layer(name):
    """Light map layers (GeoJSON) from the data folder, for the map on the website."""
    resp = send_from_directory(settings.LAYERS_DIR, name)
    resp.headers["Cache-Control"] = "public, max-age=3600"
    return resp


@app.get("/api/admin/check")
def api_admin_check():
    return (jsonify(ok=True), 200) if not need_admin() else (jsonify(error="wrong key"), 401)


# ---- each module registers its own /api routes
hazard.init_app(app)                                      # /api/assess, /api/locate
centers.init_app(app, need_admin)                         # /api/centers, /api/sim, admin edits
routing.init_app(app, centers.snapshot)                   # /api/route
alerts.init_app(app, need_admin, lambda: staff.can("post_alerts"), staff.name)   # /api/feed, staff alert posting
assist.init_app(app, need_admin, hazard.assess, alerts.current_feed, centers.snapshot, staff.name)  # Lilikas Assist (AI)
overview.init_app(app, hazard.assess, alerts.current_feed, centers.snapshot)             # /api/overview
weather.init_app(app, hazard.assess, alerts.current_feed)                                 # /api/weather (Open-Meteo)
auth.init_app(app)                                        # /api/auth/*, /api/me/preferences (residents)
tts.init_app(app)                                         # /api/assist/speak (natural Tagalog voice, ElevenLabs)
stt.init_app(app)                                         # /api/assist/transcribe (Whisper: Tagalog/English/Taglish)
staff.init_app(app, key_ok)                               # /api/staff/*, /api/admin/staff (admin site log-in)
admin_api.init_app(app, alerts.current_feed, centers.snapshot,          # /api/admin/overview, residents, guides
                   lambda lat, lon: overview.build(lat, lon, hazard.assess, alerts.current_feed, centers.snapshot))
plans.init_app(app)                                       # /api/plan.pdf (download the evacuation plan)
alert_dispatch.init_app(app)                              # /api/me/alert-contacts, delivery status/history

if __name__ == "__main__":
    centers.start()
    alerts.start()
    alert_dispatch.start()
    ai = ai_client.describe()
    print("Lilikas Assist AI: " + (f"ON ({ai['model']} via {ai['base_url']})" if ai["enabled"]
                                   else "OFF, using simple rules (set AI_API_KEY in backend/.env to turn it on)"))
    print(f"Website origins allowed: {', '.join(ORIGINS)}")
    d = db.describe()
    print("Database: " + (f"Neon / PostgreSQL at {d['where']}" if d["kind"] == "postgresql" else f"SQLite file {d['where']}"))
    print(f"\nAPI: http://127.0.0.1:{os.environ.get('PORT', 5000)}/api/health   admin key: {ADMIN_KEY}")
    try:
        print("Admin site: " + ("no staff accounts yet. Open the admin site and use the admin key above to set up "
                                "the first city admin." if staff.count() == 0 else f"{staff.count()} staff account(s)."))
    except Exception as exc:
        print(f"Admin site: could not read staff accounts ({exc})")
    print()
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", 5000)), debug=False)

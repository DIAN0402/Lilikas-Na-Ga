"""Earthquake relevance: only quakes that matter near Batangas City are kept."""
from datetime import datetime, timedelta

import alerts
import db


def _quake(lat, lon, mag, when=None, location="Test epicenter"):
    return {"latitude": lat, "longitude": lon, "magnitudeNumeric": mag,
            "location": location, "depth": "10 km",
            "datetime": (when or datetime.now(alerts.PHT)).isoformat()}


def _alert(lat, lon, mag, when=None):
    q = _quake(lat, lon, mag, when)
    parsed = alerts.read_quake(q)
    assert parsed is not None
    return alerts.make_alert(q, parsed)


def test_fetch_quakes_calls_only_the_recent_earthquakes_endpoint(monkeypatch):
    seen = []

    class Response:
        def read(self):
            return b'{"data": [{"id": 1}]}'

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    def fake_urlopen(req, timeout):
        seen.append(req.full_url)
        return Response()

    monkeypatch.setattr(alerts.urllib.request, "urlopen", fake_urlopen)
    assert alerts.fetch_quakes() == [{"id": 1}]
    assert seen == [f"{alerts.QUAKE_URL}/earthquakes/recent/{alerts.FETCH_COUNT}"]


def test_small_quakes_are_kept_only_very_close_to_the_city():
    assert _alert(13.65, 121.0, 1.5) is not None        # ~4 km, near the city
    assert _alert(13.4, 120.9, 2.9) is not None         # ~24 km, still within 30 km
    assert _alert(14.1153, 120.9621, 1.5) is None       # Tagaytay, ~33 km
    assert _alert(14.1153, 120.9621, 3.9) is None       # under 4.0 and too far


def test_magnitude_four_is_kept_close_and_dropped_far_away():
    assert _alert(14.5995, 120.9842, 4.2) is not None   # Manila, ~85 km
    assert _alert(15.186, 120.56, 4.2) is None          # Clark, ~159 km
    assert _alert(15.186, 120.56, 5.0) is None          # still too far


def test_quakes_older_than_the_active_window_are_dropped():
    old = datetime.now(alerts.PHT) - timedelta(hours=30)
    assert _alert(13.65, 121.0, 4.5, when=old) is None


def test_loading_drops_stored_quakes_that_no_longer_match():
    now = datetime.now(alerts.PHT)
    far = {"id": "far1", "kind": "earthquake", "magnitude": 4.6, "distance_km": 400.0,
           "time": (now - timedelta(minutes=3)).isoformat(), "location": "Mindanao"}
    near = {"id": "near1", "kind": "earthquake", "magnitude": 4.2, "distance_km": 40.0,
            "time": (now - timedelta(minutes=2)).isoformat(), "location": "Batangas"}
    staff = {"id": "local1", "kind": "local", "title": "Road closed",
             "time": (now - timedelta(minutes=1)).isoformat(),
             "expires": (now + timedelta(hours=2)).isoformat(), "steps": []}
    with db.tx() as con:
        con.execute("DELETE FROM alerts")
        con.executemany("INSERT INTO alerts (id, time, data) VALUES (?, ?, ?)",
                        [(a["id"], a["time"], db.dumps(a)) for a in (far, near, staff)])

    alerts._load()
    assert {a["id"] for a in alerts.ALERTS} == {"near1", "local1"}

def test_fetch_quakes_uses_singular_recent_endpoint(monkeypatch):
    called = []

    class Resp:
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def read(self): return b'{"data": []}'

    def fake_urlopen(req, timeout=15):
        called.append(req.full_url)
        return Resp()

    monkeypatch.setattr(alerts.urllib.request, "urlopen", fake_urlopen)
    assert alerts.fetch_quakes() == []
    assert called == [f"{alerts.QUAKE_URL}/earthquake/recent/{alerts.FETCH_COUNT}"]

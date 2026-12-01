import json, urllib.error, urllib.parse
import routing

PED = {"trip": {"status": 0, "legs": [{"shape": "_p~iF~ps|U_ulLnnqC"}], "summary": {"time": 600, "length": 1.2}}}
MATRIX = {"sources_to_targets": [[{"to_index": 1, "time": 900, "distance": 2.0}, {"to_index": 0, "time": 300, "distance": 0.5}]]}

def test_falls_back_to_valhalla_when_osrm_is_blocked(monkeypatch):
    calls = []
    def fake(url):
        calls.append(url)
        if url.startswith(routing.ROUTE_SERVER):
            raise urllib.error.URLError("blocked by this network")
        body = json.loads(urllib.parse.unquote(url.split("?json=", 1)[1]))
        return MATRIX if "sources_to_targets" in url else PED
    monkeypatch.setattr(routing, "_http_json", fake)
    monkeypatch.setattr(routing, "_down_until", {})
    t = routing.road_table("walking", (13.78, 121.07), [{"lat": 13.76, "lon": 121.06}, {"lat": 13.79, "lon": 121.08}])
    assert t == [(5.0, 0.5), (15.0, 2.0)]                       # sorted by target, minutes from Valhalla
    assert "osrm" in routing._down_until                         # OSRM skipped for a while, not retried every time
    geom, minutes, km = routing.road_route("walking", (13.78, 121.07), (13.76, 121.06))
    assert len(geom) >= 2 and km == 1.2 and minutes == 10.0
    assert sum(u.startswith(routing.ROUTE_SERVER) for u in calls) == 1   # blocked server asked only once

def test_drive_uses_car_roads_and_cautious_time(monkeypatch):
    seen = []
    def fake(url):
        seen.append(json.loads(urllib.parse.unquote(url.split("?json=", 1)[1]))["costing"])
        return PED
    monkeypatch.setattr(routing, "_http_json", fake)
    monkeypatch.setattr(routing, "_down_until", {})
    geom, minutes, km = routing.road_route("driving", (13.78, 121.07), (13.76, 121.06))
    assert seen == ["auto"] and minutes == km / routing.DRIVE_KMH * 60

def test_unroutable_point_does_not_mark_server_down(monkeypatch):
    def fake(url):
        raise urllib.error.HTTPError(url, 400, "No path could be found", {}, None)
    monkeypatch.setattr(routing, "_http_json", fake)
    monkeypatch.setattr(routing, "_down_until", {})
    try:
        routing.road_route("walking", (13.78, 121.07), (13.76, 121.06))
    except urllib.error.HTTPError:
        pass
    assert routing._down_until == {}

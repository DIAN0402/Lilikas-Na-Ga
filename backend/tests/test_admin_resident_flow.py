"""Back-test: everything staff change on the admin site must show up correctly on the resident site.

Each test does the staff action through the admin API, then reads the same data through the resident API.
"""
import pytest

import alerts
import assist
import centers


@pytest.fixture(autouse=True)
def clean_alerts():
    """Alerts live in memory for the whole test run; start and end each test with none."""
    saved = list(alerts.ALERTS)
    alerts.ALERTS.clear()
    yield
    alerts.ALERTS[:] = saved

POB = {"lat": 13.7565, "lon": 121.0583}          # the tests' place_name() says this is Brgy. Poblacion


def staff(client, admin):
    r = client.post("/api/staff/setup", json={"admin_key": admin["X-Admin-Key"], "name": "Maria Santos",
                                             "email": "maria@batangascity.gov.ph", "password": "longpassword1"})
    assert r.status_code == 201
    return {"X-Staff-Token": r.get_json()["token"]}


def resident(client, barangay="Brgy. Poblacion, Batangas City", topics=("rain_flood", "local")):
    r = client.post("/api/auth/signup", json={"name": "Juan Dela Cruz", "contact": f"juan{len(barangay)}@email.com",
                                              "password": "password12", "agree": True})
    auth = {"Authorization": "Bearer " + r.get_json()["token"]}
    client.put("/api/me/preferences", headers=auth, json={"barangay": barangay, "alert_topics": list(topics), **POB})
    return auth


def feed_ids(client):
    return {a["id"]: a for a in client.get("/api/feed").get_json()["alerts"]}


# ---------------------------------------------------------------- alerts
def test_posted_alert_reaches_the_resident_feed_with_every_field(client, admin):
    boss = staff(client, admin)
    a = client.post("/api/admin/alerts", headers=boss, json={
        "kind": "rain_flood", "level": "high", "title": "Orange rainfall warning", "summary": "Heavy rain for 3 hours.",
        "summary_fil": "Malakas na ulan.", "hours": 3, "steps": ["Move to higher ground | Bring your go-bag"],
        "source": "PAGASA"}).get_json()
    seen = feed_ids(client)[a["id"]]
    assert seen["title"] == "Orange rainfall warning" and seen["level"] == "high" and seen["source"] == "PAGASA"
    assert seen["summary_fil"] == "Malakas na ulan." and seen["steps"][0]["title"] == "Move to higher ground"
    assert seen["expired"] is False and seen["area"] == "Batangas City"
    # it is the top alert on the resident Overview, and raises the situation (rain advisory) for everyone
    ov = client.get("/api/overview", query_string=POB).get_json()
    assert ov["alert"]["id"] == a["id"]
    assert any(e["kind"] == "advisory" for e in ov["evidence"])


def test_ending_and_removing_an_alert_updates_the_resident_side(client, admin):
    boss = staff(client, admin)
    aid = client.post("/api/admin/alerts", headers=boss, json={"kind": "local", "title": "Road closed", "hours": 5,
                                                                "evac_order": True}).get_json()["id"]
    assert client.get("/api/overview", query_string=POB).get_json()["evacuation_order"]["active"] is True
    client.post(f"/api/admin/alerts/{aid}/end", headers=boss)
    assert feed_ids(client)[aid]["expired"] is True                         # moves to "Past alerts"
    assert client.get("/api/overview", query_string=POB).get_json()["evacuation_order"]["active"] is False
    client.delete(f"/api/admin/alerts/{aid}", headers=boss)
    assert aid not in feed_ids(client)


def test_barangay_alert_only_affects_that_barangay(client, admin):
    boss = staff(client, admin)
    wawa = client.post("/api/admin/alerts", headers=boss, json={"kind": "local", "title": "Evacuate now", "hours": 2,
                                                                "evac_order": True, "barangays": ["Brgy. Wawa"]}).get_json()
    assert wawa["id"] in feed_ids(client)                                     # still listed on the Alerts page
    ov = client.get("/api/overview", query_string=POB).get_json()            # resident in Poblacion
    assert ov["evacuation_order"]["active"] is False and ov["alert"] is None
    client.post("/api/admin/alerts", headers=boss, json={"kind": "local", "title": "Evacuate Poblacion", "hours": 2,
                                                          "evac_order": True, "barangays": ["poblacion"]})
    ov = client.get("/api/overview", query_string=POB).get_json()
    assert ov["evacuation_order"] == {"active": True, "title": "Evacuate Poblacion", "source": "Local government"}


def test_reach_counts_match_residents_preferences(client, admin):
    boss = staff(client, admin)
    resident(client, "Brgy. Poblacion, Batangas City", ("rain_flood",))
    resident(client, "Brgy. Wawa, Batangas City", ("rain_flood", "local"))
    reach = lambda kind, b="": client.get(f"/api/admin/reach?kind={kind}&barangays={b}", headers=boss).get_json()["residents"]
    assert reach("rain_flood") == 2 and reach("local") == 1
    assert reach("rain_flood", "Wawa") == 1 and reach("local", "Brgy. Poblacion") == 0


def test_sms_and_email_follow_the_alert_barangays(client, admin, monkeypatch):
    import alert_dispatch
    feed = [{"id": "x1", "category": "local", "evac_order": True, "title": "Evacuate", "barangays": ["Wawa"],
             "issued": "2099-01-01T00:00:00+08:00", "expired": False}]
    contacts = [{"id": "c1", "user_id": "u1", "channel": "sms", "contact": "+639170000001", "barangay": "Wawa",
                 "created": "2020-01-01T00:00:00+08:00"},
                {"id": "c2", "user_id": "u2", "channel": "sms", "contact": "+639170000002", "barangay": "Poblacion",
                 "created": "2020-01-01T00:00:00+08:00"},
                {"id": "c3", "user_id": "u3", "channel": "sms", "contact": "+639170000003", "barangay": None,
                 "created": "2020-01-01T00:00:00+08:00"}]
    sent = []
    monkeypatch.setattr(alert_dispatch.delivery, "channel_configured", lambda ch: True)
    monkeypatch.setattr(alert_dispatch, "_record", lambda *a, **k: None)
    monkeypatch.setattr(alert_dispatch, "_already_sent", lambda *a: False)
    monkeypatch.setattr(alert_dispatch, "_failed_attempts", lambda *a: 0)
    alert_dispatch.dispatch_once(feed=feed, contacts=contacts, sms_sender=lambda to, body: sent.append(to))
    assert sent == ["+639170000001", "+639170000003"]      # Wawa, and the one with no barangay saved; not Poblacion


# ---------------------------------------------------------------- evacuation centers
def test_center_edits_show_on_the_resident_map(client, admin):
    boss = staff(client, admin)
    client.post("/api/sim", headers=boss, json={"mode": "paused"})
    r = client.post("/api/centers/a", headers=boss, json={"capacity": 120, "occupied": 120, "status": "open"})
    assert r.status_code == 200 and r.get_json()["status"] == "full"        # open + no room left = full
    c = next(x for x in client.get("/api/centers").get_json() if x["id"] == "a")
    assert (c["capacity"], c["occupied"], c["status"]) == (120, 120, "full")
    client.post("/api/centers/a", headers=boss, json={"status": "closed", "note": "Checked by staff"})
    assert next(x for x in client.get("/api/centers").get_json() if x["id"] == "a")["status"] == "closed"
    client.post("/api/centers/a", headers=boss, json={"status": "open", "occupied": 10})
    client.post("/api/sim", headers=boss, json={"mode": "paused"})


def test_added_and_removed_centers(client, admin):
    boss = staff(client, admin)
    new = client.post("/api/admin/centers", headers=boss, json={"name": "Barangay Hall Wawa", "lat": 13.7565,
                                                                "lon": 121.0583, "capacity": 80,
                                                                "facilities": ["Water", "Bogus"]}).get_json()
    listed = {c["id"]: c for c in client.get("/api/centers").get_json()}
    assert listed[new["id"]]["name"] == "Barangay Hall Wawa" and listed[new["id"]]["facilities"] == ["Water"]
    client.delete(f"/api/centers/{new['id']}", headers=boss)
    assert new["id"] not in {c["id"] for c in client.get("/api/centers").get_json()}


def test_centers_need_a_staff_log_in(client, admin):
    staff(client, admin)
    juan = resident(client)
    assert client.post("/api/centers/a", headers=juan, json={"status": "closed", "note": "Checked by staff"}).status_code == 401
    assert client.post("/api/admin/centers", json={"name": "X"}).status_code == 401
    assert client.delete("/api/centers/a").status_code == 401
    assert client.post("/api/sim", json={"mode": "storm"}).status_code == 401


# ---------------------------------------------------------------- guides (Lilikas Assist)
def test_guides_added_edited_and_removed_reach_assist(client, admin):
    boss = staff(client, admin)
    gd = client.post("/api/admin/guides", headers=boss, json={
        "headline": "Unplug appliances before water rises", "topic": "Flood", "details": ["Turn off the main switch"],
        "tags": ["always"], "verified": True, "source": "CDRRMO"}).get_json()["guide"]
    rows = {g["id"]: g for g in client.get("/api/assist/guides").get_json()["guides"]}
    assert rows[gd["id"]]["headline"] == "Unplug appliances before water rises" and rows[gd["id"]]["verified"] is True
    client.put(f"/api/admin/guides/{gd['id']}", headers=boss, json={"headline": "Turn off power before water rises"})
    rows = {g["id"]: g for g in client.get("/api/assist/guides").get_json()["guides"]}
    assert rows[gd["id"]]["headline"] == "Turn off power before water rises"
    first = assist.file_guides()[0]["id"]                                     # a guide from guides.json
    client.delete(f"/api/admin/guides/{first}", headers=boss)
    client.delete(f"/api/admin/guides/{gd['id']}", headers=boss)
    ids = {g["id"] for g in client.get("/api/assist/guides").get_json()["guides"]}
    assert first not in ids and gd["id"] not in ids
    ctx = client.get("/api/assist/context", query_string=POB).get_json()
    assert all(g["id"] not in (first, gd["id"]) for g in ctx["guides"])


# ---------------------------------------------------------------- resident reports
def test_resident_report_reaches_the_admin_queue_and_overview(client, admin):
    boss = staff(client, admin)
    r = client.post("/api/assist/report", json={"report_type": "flood", "water_level": "knee", "life_in_danger": True,
                                                "people_count": 3, "barangay": "Brgy. Poblacion, Batangas City",
                                                "quote": "Baha na dito", **POB})
    assert r.status_code == 201
    rid = r.get_json()["id"]
    rep = next(x for x in client.get("/api/admin/reports", headers=boss).get_json()["reports"] if x["id"] == rid)
    assert rep["status"] == "new" and rep["water_level"] == "knee" and rep["life_in_danger"] is True
    k = client.get("/api/admin/overview", headers=boss).get_json()
    assert k["kpis"]["reports_new"] == 1 and k["kpis"]["life_in_danger_open"] == 1
    assert k["barangays"][0]["barangay"] == "Poblacion"
    client.post(f"/api/admin/reports/{rid}", headers=boss, json={"status": "resolved", "note": "Checked by staff"})
    k = client.get("/api/admin/overview", headers=boss).get_json()["kpis"]
    assert k["reports_new"] == 0 and k["life_in_danger_open"] == 0


# ---------------------------------------------------------------- residents and overview numbers
def test_admin_counts_match_signed_up_residents(client, admin):
    boss = staff(client, admin)
    resident(client, "Brgy. Wawa, Batangas City")
    resident(client, "13.75, 121.05")                                         # coordinates are never a barangay
    s = client.get("/api/admin/residents", headers=boss).get_json()
    assert s["total"] == 2 and s["with_location"] == 2 and s["alerts_on"] == 2
    assert {b["barangay"] for b in s["by_barangay"]} == {"Wawa", "Not set"}
    k = client.get("/api/admin/overview", headers=boss).get_json()["kpis"]
    assert k["residents"] == 2 and k["centers_total"] == len(centers.snapshot())
    assert k["people_in_centers"] == sum(c["occupied"] for c in centers.snapshot() if c["status"] in ("open", "full"))


# ---------------------------------------------------------------- residents see their report's status
def test_resident_sees_the_status_staff_set_on_their_report(client, admin):
    boss = staff(client, admin)
    sent = client.post("/api/assist/report", json={"report_type": "flood", "water_level": "knee", "client_id": "cabc123",
                                                   "barangay": "Poblacion", **POB}).get_json()
    mine = lambda ref: client.get(f"/api/assist/my-reports?refs={ref}").get_json()["reports"]
    r = mine(f"{sent['id']}:cabc123")
    assert r[0]["status"] == "new" and r[0]["report_type"] == "flood" and r[0]["status_changed"] is None
    client.post(f"/api/admin/reports/{sent['id']}", headers=boss, json={"status": "responding", "note": "Team 2 en route"})
    r = mine(f"{sent['id']}:cabc123")
    assert r[0]["status"] == "responding" and r[0]["status_changed"]
    assert "note" not in r[0] and "history" not in r[0] and "assigned_to" not in r[0]   # no staff details leak
    assert mine(f"{sent['id']}:wrongcode") == [] and mine(sent["id"]) == []             # the browser's code is needed


def test_risk_card_shows_temperature_not_rain_millimetres(client, monkeypatch):
    import weather
    monkeypatch.setattr(weather, "fetch_forecast", lambda lat, lon: {"current": {"temperature_2m": 27.4}})
    monkeypatch.setattr(assist, "rain_last_3h", lambda lat, lon: 1.6)
    d = client.get("/api/overview", query_string=POB).get_json()
    assert "27.4°C now" in d["risk"]["factors"] and not any("mm" in f for f in d["risk"]["factors"])
    assert d["rain"]["temp_c"] == 27.4 and "27.4°C" in d["chips"]
    assert not any("mm" in c for c in d["chips"])

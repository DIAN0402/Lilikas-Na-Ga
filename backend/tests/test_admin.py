"""The separate admin site's API: staff log-in, roles, and the admin-only routes."""
import assist


def setup_admin(client, admin):
    r = client.post("/api/staff/setup", json={"admin_key": admin["X-Admin-Key"], "name": "Maria Santos",
                                             "email": "maria@batangascity.gov.ph", "password": "longpassword1"})
    assert r.status_code == 201
    return {"X-Staff-Token": r.get_json()["token"]}


def add_staff(client, boss, **kw):
    body = {"name": "Liza Cruz", "email": "liza@batangascity.gov.ph", "role": "barangay_staff", "area": "Brgy. Wawa",
            "password": "anotherpass1", **kw}
    assert client.post("/api/admin/staff", headers=boss, json=body).status_code == 201
    r = client.post("/api/staff/login", json={"email": body["email"], "password": body["password"]})
    return {"X-Staff-Token": r.get_json()["token"]}


def test_first_admin_needs_the_setup_key_and_only_once(client, admin):
    assert client.get("/api/staff/setup").get_json()["needed"] is True
    bad = client.post("/api/staff/setup", json={"admin_key": "wrong", "name": "X Y", "email": "x@y.ph", "password": "longpassword1"})
    assert bad.status_code == 401
    boss = setup_admin(client, admin)
    assert client.get("/api/staff/me", headers=boss).get_json()["staff"]["role"] == "city_admin"
    assert client.get("/api/staff/setup").get_json()["needed"] is False
    assert client.post("/api/staff/setup", json={}).status_code == 409


def test_resident_log_in_cannot_open_admin_routes(client, admin):
    setup_admin(client, admin)
    r = client.post("/api/auth/signup", json={"name": "Juan Dela Cruz", "contact": "juan@email.com",
                                              "password": "password12", "agree": True})
    token = r.get_json()["token"]
    for headers in ({"Authorization": "Bearer " + token}, {"X-Staff-Token": token}):
        assert client.get("/api/admin/overview", headers=headers).status_code == 401
        assert client.get("/api/admin/reports", headers=headers).status_code == 401


def test_roles_limit_what_staff_can_do(client, admin):
    boss = setup_admin(client, admin)
    liza = add_staff(client, boss)
    assert client.post("/api/admin/staff", headers=liza, json={}).status_code == 403
    post = {"kind": "rain_flood", "title": "Flood warning", "hours": 2, "barangays": ["Brgy. Wawa"]}
    assert client.post("/api/admin/alerts", headers=liza, json=post).status_code == 403
    sid = next(s["id"] for s in client.get("/api/admin/staff", headers=boss).get_json()["staff"] if s["name"] == "Liza Cruz")
    client.put(f"/api/admin/staff/{sid}", headers=boss, json={"can_post_alerts": True})
    a = client.post("/api/admin/alerts", headers=liza, json=post).get_json()
    assert a["barangays"] == ["Wawa"] and a["area"].startswith("Brgy. Wawa")
    assert client.get("/api/admin/alerts", headers=boss).get_json()["alerts"][0]["created_by"] == "Liza Cruz"
    client.put(f"/api/admin/staff/{sid}", headers=boss, json={"active": False})
    assert client.get("/api/staff/me", headers=liza).status_code == 401


def test_report_status_assignment_and_history(client, admin):
    boss = setup_admin(client, admin)
    assist.save_report({"id": "r1", "client_id": None, "created": "2026-07-20T10:00:00+08:00", "status": "new",
                        "report_type": "flood", "barangay": "Wawa", "lat": 13.75, "lon": 121.05, "quote": "baha"})
    r = client.post("/api/admin/reports/r1", headers=boss,
                    json={"status": "responding", "assigned_to": "Rescue team 2", "note": "On the way"}).get_json()
    assert r["status"] == "responding" and r["assigned_to"] == "Rescue team 2"
    assert r["history"][-1]["by"] == "Maria Santos" and r["notes"][0]["text"] == "On the way"
    assert client.post("/api/admin/reports/r1", headers=boss, json={"status": "nope", "note": "Checked by staff"}).status_code == 400


def test_guide_edits_reach_assist(client, admin):
    boss = setup_admin(client, admin)
    gid = assist.load_guides()[0]["id"]
    g = client.put(f"/api/admin/guides/{gid}", headers=boss, json={"verified": True, "source": "NDRRMC"}).get_json()["guide"]
    assert g["status"] == "verified" and g["reviewed_by"] == "Maria Santos"
    assert next(x for x in assist.load_guides() if x["id"] == gid)["verified"] is True
    new = client.post("/api/admin/guides", headers=boss, json={"topic": "Flood", "headline": "Boil water after a flood",
                                                               "details": "Wait for the barangay notice", "tags": ["flood_high"]})
    assert new.status_code == 201
    client.delete(f"/api/admin/guides/{gid}", headers=boss)
    ids = [x["id"] for x in assist.load_guides()]
    assert gid not in ids and new.get_json()["guide"]["id"] in ids


def test_overview_and_residents_are_counts_only(client, admin):
    boss = setup_admin(client, admin)
    client.post("/api/auth/signup", json={"name": "Juan Dela Cruz", "contact": "juan@email.com", "password": "password12",
                                          "agree": True, "barangay": "Brgy. Wawa, Batangas City"})
    k = client.get("/api/admin/overview", headers=boss).get_json()["kpis"]
    assert k["residents"] == 1 and k["centers_total"] >= 1
    res = client.get("/api/admin/residents", headers=boss).get_json()
    assert res["by_barangay"] == [{"barangay": "Wawa", "count": 1}]
    assert "juan" not in str(res).lower()


def test_old_records_with_coordinates_count_as_barangay_not_set():
    import admin_api
    assert admin_api.barangay_name("Brgy. 13.7689, 121.0702") == ""
    assert admin_api.barangay_name("Pinned spot, Batangas City") == ""
    assert admin_api.barangay_name("Brgy. Santa Rita Karsada, Batangas City") == "Santa Rita Karsada"


def test_status_change_needs_a_note(client, admin):
    boss = setup_admin(client, admin)
    assist.save_report({"id": "r2", "client_id": None, "created": "2026-07-20T10:00:00+08:00", "status": "new",
                        "report_type": "flood", "barangay": "Wawa", "lat": 13.75, "lon": 121.05, "quote": "baha"})
    r = client.post("/api/admin/reports/r2", headers=boss, json={"status": "verified"})
    assert r.status_code == 400 and r.get_json()["field"] == "note"
    r = client.post("/api/admin/reports/r2", headers=boss, json={"status": "verified", "note": "   "})
    assert r.status_code == 400
    r = client.post("/api/admin/reports/r2", headers=boss, json={"status": "verified", "note": "Called the caller back"}).get_json()
    assert r["status"] == "verified" and r["notes"][-1]["text"] == "Called the caller back"
    # assigning a team alone still works without a note
    assert client.post("/api/admin/reports/r2", headers=boss, json={"assigned_to": "Rescue team 1"}).status_code == 200

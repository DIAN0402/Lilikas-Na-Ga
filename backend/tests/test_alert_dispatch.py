from datetime import datetime, timedelta, timezone

import alert_dispatch
import delivery


def _signup(client, contact="juan@example.com"):
    r = client.post("/api/auth/signup", json={
        "name": "Juan Dela Cruz", "contact": contact, "password": "secret123", "agree": True,
    })
    assert r.status_code == 201
    return {"Authorization": "Bearer " + r.get_json()["token"]}


def _add(client, headers, **body):
    return client.post("/api/me/alert-contacts", headers=headers, json=body)


def _alert(aid, category, title, *, evac=False, source="Local government", expired=False):
    return {
        "id": aid, "category": category, "title": title, "summary": title + " summary",
        "source": source, "area": "Batangas City", "level": "advisory", "level_label": "ADVISORY",
        "evac_order": evac, "expired": expired, "issued": datetime.now(timezone.utc).isoformat(),
        "steps": [{"title": "Follow official instructions", "text": "Check with local officials."}],
    }


def test_alert_contacts_need_login_and_validate(client):
    assert client.get("/api/me/alert-contacts").status_code == 401
    assert client.post("/api/me/alert-contacts", json={}).status_code == 401
    h = _signup(client)

    assert _add(client, h, name="Maria", contact="0917 123 4567", consent=True).status_code == 201
    assert _add(client, h, name="Maria", contact="0917 123 4567", consent=True).status_code == 409
    assert _add(client, h, name="Maria", contact="0917 123 4567", consent=False).status_code == 400
    assert _add(client, h, name="Bad", contact="not-a-contact", consent=True).status_code == 400
    assert _add(client, h, name="Bad", contact="maria@example.com", channel="sms", consent=True).status_code == 400

    data = client.get("/api/me/alert-contacts", headers=h).get_json()
    assert len(data["contacts"]) == 1
    contact = data["contacts"][0]
    assert contact["channel"] == "sms" and contact["contact"] == "09171234567"

    assert client.delete(f"/api/me/alert-contacts/{contact['id']}").status_code == 401
    assert client.delete(f"/api/me/alert-contacts/{contact['id']}", headers=h).status_code == 200
    assert client.get("/api/me/alert-contacts", headers=h).get_json()["contacts"] == []


def test_delivery_status_and_unconfigured_test(client, monkeypatch):
    monkeypatch.delenv("SMTP_HOST", raising=False)
    monkeypatch.delenv("SMS_WEBHOOK_URL", raising=False)
    monkeypatch.delenv("TEXTBEE_API_KEY", raising=False)
    monkeypatch.delenv("TWILIO_ACCOUNT_SID", raising=False)
    status = client.get("/api/alert-delivery/status").get_json()
    assert set(status["channels"]) == {"email", "sms"}
    assert "evacuation orders" in status["rule"]

    h = _signup(client, "maria@example.com")
    contact = _add(client, h, name="Maria", contact="maria@example.com", consent=True).get_json()["contact"]
    r = client.post(f"/api/me/alert-contacts/{contact['id']}/test", headers=h)
    assert r.status_code == 503


def test_only_evacuation_and_local_government_alerts_are_sent(client, monkeypatch):
    h = _signup(client, "juan@example.com")
    _add(client, h, name="Juan", contact="juan@example.com", consent=True)
    monkeypatch.setattr(delivery, "channel_configured", lambda channel: True)

    sent = []
    feed = [
        _alert("eq", "earthquake", "Magnitude 5 earthquake", source="PHIVOLCS"),
        _alert("storm", "storm", "Tropical cyclone", source="Bagyo"),
        _alert("rain", "rain_flood", "Rain forecast", source="PAGASA"),
        _alert("local", "local", "Local government advisory"),
        _alert("evac", "rain_flood", "Evacuation order", evac=True, source="Barangay"),
    ]
    summary = alert_dispatch.dispatch_once(
        feed=feed,
        email_sender=lambda to, subject, body: sent.append(body),
        sms_sender=lambda to, body: sent.append(body),
    )
    assert summary["sent"] == 2 and summary["failed"] == 0
    joined = "\n".join(sent)
    assert "Local government advisory" in joined
    assert "Evacuation order" in joined
    assert "Magnitude 5 earthquake" not in joined
    assert "Tropical cyclone" not in joined
    assert "Rain forecast" not in joined

    # A second run must not send the same alert to the same contact again.
    again = alert_dispatch.dispatch_once(
        feed=feed,
        email_sender=lambda to, subject, body: sent.append(body),
        sms_sender=lambda to, body: sent.append(body),
    )
    assert again["sent"] == 0 and len(sent) == 2


def test_failed_delivery_is_retried_only_three_times(client, monkeypatch):
    h = _signup(client, "juan@example.com")
    _add(client, h, name="Juan", contact="juan@example.com", consent=True)
    monkeypatch.setattr(delivery, "channel_configured", lambda channel: True)
    calls = []

    def fail(to, subject, body):
        calls.append(to)
        raise delivery.DeliveryError("gateway down")

    for _ in range(4):
        alert_dispatch.dispatch_once(feed=[_alert("local", "local", "Local advisory")], email_sender=fail)
    assert len(calls) == 3


def test_contacts_only_receive_alerts_posted_after_they_were_added(client, monkeypatch):
    h = _signup(client, "juan@example.com")
    _add(client, h, name="Juan", contact="juan@example.com", consent=True)
    monkeypatch.setattr(delivery, "channel_configured", lambda channel: True)

    sent = []
    old = _alert("old", "local", "Old advisory")
    old["issued"] = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    new = _alert("new", "local", "New advisory")
    summary = alert_dispatch.dispatch_once(
        feed=[old, new],
        email_sender=lambda to, subject, body: sent.append(body),
    )
    assert summary["sent"] == 1
    assert "New advisory" in sent[0] and "Old advisory" not in sent[0]


def test_delivery_history_lists_attempts(client, monkeypatch):
    h = _signup(client, "juan@example.com")
    _add(client, h, name="Juan", contact="juan@example.com", consent=True)
    monkeypatch.setattr(delivery, "channel_configured", lambda channel: True)
    alert_dispatch.dispatch_once(
        feed=[_alert("local", "local", "Local advisory")],
        email_sender=lambda to, subject, body: None,
    )
    rows = client.get("/api/me/alert-deliveries", headers=h).get_json()["deliveries"]
    assert rows and rows[0]["alert_title"] == "Local advisory" and rows[0]["status"] == "sent"

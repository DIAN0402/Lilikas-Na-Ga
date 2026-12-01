"""textbee SMS delivery: configuration, request shape and error messages."""
import json
import urllib.error
from datetime import datetime, timezone

import pytest

import alert_dispatch
import delivery


class _Response:
    def __init__(self, body=b"{}"):
        self.body = body

    def read(self, n=-1):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _only_textbee(monkeypatch, key="tb-test-key"):
    monkeypatch.delenv("SMS_WEBHOOK_URL", raising=False)
    monkeypatch.delenv("TWILIO_ACCOUNT_SID", raising=False)
    monkeypatch.delenv("TEXTBEE_DEVICE_ID", raising=False)
    monkeypatch.delenv("TEXTBEE_BASE_URL", raising=False)
    monkeypatch.setenv("TEXTBEE_API_KEY", key)


def _signup(client):
    r = client.post("/api/auth/signup", json={
        "name": "Maria Santos", "contact": "maria@example.com",
        "password": "secret123", "agree": True,
    })
    assert r.status_code == 201
    return {"Authorization": "Bearer " + r.get_json()["token"]}


def _local_alert():
    return {
        "id": "local-1", "category": "local", "title": "Local government advisory",
        "summary": "Move to higher ground.", "source": "Batangas City",
        "area": "Batangas City", "level": "advisory", "level_label": "ADVISORY",
        "evac_order": False, "expired": False, "issued": datetime.now(timezone.utc).isoformat(),
        "steps": [],
    }


def test_textbee_is_reported_as_the_sms_provider(monkeypatch):
    _only_textbee(monkeypatch)
    assert delivery.sms_configured()
    status = delivery.status()
    assert status["sms"]["configured"] is True
    assert status["sms"]["provider"] == "textbee"
    assert status["sms"]["hint"] is None


def test_webhook_still_wins_when_both_are_set(monkeypatch):
    _only_textbee(monkeypatch)
    monkeypatch.setenv("SMS_WEBHOOK_URL", "https://gateway.example/send")
    assert delivery.status()["sms"]["provider"] == "Webhook"


def test_textbee_sends_to_the_number_saved_in_alert_contacts(client, monkeypatch):
    """The dispatch loop must hand textbee the number stored in alert_contacts."""
    _only_textbee(monkeypatch)
    headers = _signup(client)
    saved = client.post("/api/me/alert-contacts", headers=headers, json={
        "name": "Maria", "contact": "0917 123 4567", "consent": True,
    })
    assert saved.status_code == 201

    calls = []

    def fake_urlopen(req, timeout=0):
        calls.append(req)
        return _Response()

    monkeypatch.setattr(delivery.urllib.request, "urlopen", fake_urlopen)
    summary = alert_dispatch.dispatch_once(feed=[_local_alert()])

    assert summary["sent"] == 1 and summary["failed"] == 0
    assert len(calls) == 1
    req = calls[0]
    assert req.full_url == "https://api.textbee.dev/api/v1/gateway/send-sms"
    assert req.get_header("X-api-key") == "tb-test-key"
    payload = json.loads(req.data.decode("utf-8"))
    assert payload["recipients"] == ["+639171234567"]      # 09... -> E.164 for textbee
    assert "Local government advisory" in payload["message"]
    assert "deviceId" not in payload


def test_textbee_device_and_custom_base_url(monkeypatch):
    _only_textbee(monkeypatch)
    monkeypatch.setenv("TEXTBEE_DEVICE_ID", "device-123")
    monkeypatch.setenv("TEXTBEE_BASE_URL", "https://textbee.example/api/v1/")
    calls = []

    def fake_urlopen(req, timeout=0):
        calls.append(req)
        return _Response()

    monkeypatch.setattr(delivery.urllib.request, "urlopen", fake_urlopen)
    delivery.send_sms("09171234567", "hello")

    req = calls[0]
    assert req.full_url == "https://textbee.example/api/v1/gateway/send-sms"
    assert json.loads(req.data.decode("utf-8"))["deviceId"] == "device-123"


def test_textbee_limit_and_key_errors_are_clear(monkeypatch):
    _only_textbee(monkeypatch)

    def fail(code):
        def boom(req, timeout=0):
            raise urllib.error.HTTPError(req.full_url, code, "error", {}, None)
        return boom

    monkeypatch.setattr(delivery.urllib.request, "urlopen", fail(429))
    with pytest.raises(delivery.DeliveryError, match="limit"):
        delivery.send_sms("09171234567", "hello")

    monkeypatch.setattr(delivery.urllib.request, "urlopen", fail(401))
    with pytest.raises(delivery.DeliveryError, match="API key"):
        delivery.send_sms("09171234567", "hello")

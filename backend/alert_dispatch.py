"""Automated SMS/email alerts for evacuation orders and local-government advisories.

Only two kinds of feed items are ever sent:

    * an official evacuation order (``evac_order`` is true), whatever its category
    * a local-government advisory (category ``local``, or a rain/flood item whose
      source names a local government unit)

Earthquake, storm and PAGASA forecast items are deliberately never sent by this
module. The website still shows them on the Alerts page; this is only the
out-of-band channel for the two kinds of message people asked for.

Contacts are stored in the ``alert_contacts`` table and deliveries in
``alert_deliveries``. A background check runs every ALERT_DISPATCH_INTERVAL
seconds (default 60). A message is sent once per contact and alert; failed
attempts are retried a few times, then left alone so a broken gateway cannot
spam anyone.
"""
import logging
import os
import re
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

from flask import jsonify, request

import alerts
import auth
import db
import delivery

log = logging.getLogger(__name__)

PHT = timezone(timedelta(hours=8))
POLL = float(os.environ.get("ALERT_DISPATCH_INTERVAL", 60))
MAX_AGE_HOURS = float(os.environ.get("ALERT_DISPATCH_MAX_AGE_HOURS", 24))
MAX_ATTEMPTS = 3
ATTEMPT_WINDOW = 6 * 3600
MAX_PER_RUN = 50
MAX_CONTACTS = 10
TEST_COOLDOWN = 300

_lock = threading.Lock()                 # one dispatch at a time
_start_lock = threading.Lock()
_started = False
_test_lock = threading.Lock()
_test_sent = {}                          # user id -> last test time
_last_run = {"at": None, "considered": 0, "contacts": 0, "sent": 0, "failed": 0, "skipped": 0}


# ----------------------------------------------------------------------
# What may be sent
# ----------------------------------------------------------------------
def eligible(alert):
    """True for evacuation orders and local-government advisories only."""
    if not alert or alert.get("expired"):
        return False
    if alert.get("evac_order"):
        return True
    category = str(alert.get("category") or "")
    if category == "local":
        return True
    if category == "rain_flood":
        source = str(alert.get("source") or "").lower()
        return any(word in source for word in ("local", "barangay", "city", "municipal"))
    return False


def _issued(alert):
    try:
        value = datetime.fromisoformat(str(alert.get("issued")))
        return value if value.tzinfo else value.replace(tzinfo=PHT)
    except (TypeError, ValueError):
        return None


def _fresh(alert):
    issued = _issued(alert)
    return issued is None or datetime.now(PHT) - issued <= timedelta(hours=MAX_AGE_HOURS)


def _message(alert):
    """(subject, body) for one alert."""
    title = " ".join(str(alert.get("title") or "Emergency alert").split())
    summary = " ".join(str(alert.get("summary") or "").split())
    source = " ".join(str(alert.get("source") or "Local government").split())
    area = " ".join(str(alert.get("area") or "Batangas City").split())
    level = alert.get("level_label") or ("HIGH - PREPARE" if alert.get("level") == "high" else "ADVISORY")
    issued = _issued(alert)

    lines = [title, f"{level} - {area}"]
    if summary:
        lines += ["", summary]
    lines += ["", f"Source: {source}"]
    if issued:
        lines.append(f"Issued: {issued:%d %b %Y, %H:%M} PHT")
    steps = [s for s in (alert.get("steps") or []) if isinstance(s, dict) and s.get("title")]
    if steps:
        lines.append("")
        for step in steps[:3]:
            lines.append(f"- {step['title']}: {step.get('text', '')}")
    lines += ["", "Check that the evacuation center is open and follow official instructions.",
              "Lilikas na ga? automated alert - do not reply."]
    body = "\n".join(lines)
    return f"[Lilikas alert] {title}", body


# ----------------------------------------------------------------------
# Database helpers
# ----------------------------------------------------------------------
def _contacts():
    """Every alert contact, with the barangay its resident saved (so barangay alerts reach only that area)."""
    rows = db.query("SELECT * FROM alert_contacts ORDER BY created")
    homes = {}
    out = []
    for row in rows:
        contact = dict(row)
        uid = contact.get("user_id")
        if uid not in homes:
            user = db.one("SELECT preferences FROM users WHERE id = ?", (uid,))
            homes[uid] = (db.loads(user["preferences"], {}) or {}).get("barangay") if user else None
        contact["barangay"] = homes[uid]
        out.append(contact)
    return out


def _contacts_for(user_id):
    rows = db.query("SELECT * FROM alert_contacts WHERE user_id = ? ORDER BY created", (user_id,))
    out = []
    for row in rows:
        contact = dict(row)
        last = db.one("SELECT status, created, detail FROM alert_deliveries "
                      "WHERE contact_id = ? ORDER BY created DESC LIMIT 1", (contact["id"],))
        out.append(_public(contact) | {"last_delivery": dict(last) if last else None})
    return out


def _public(contact):
    return {"id": contact["id"], "name": contact["name"], "contact": contact["contact"],
            "channel": contact["channel"], "created": contact["created"], "consent": contact["consent"]}


def _already_sent(alert_id, contact_id, channel):
    return bool(db.one("SELECT 1 FROM alert_deliveries WHERE alert_id = ? AND contact_id = ? "
                       "AND channel = ? AND status = 'sent' LIMIT 1", (alert_id, contact_id, channel)))


def _posted_before_contact(alert, contact):
    """True when the alert was already posted before this contact was saved.

    Contacts only receive alerts posted after they were added, so adding a
    contact never sends a backlog of older alerts (which would waste SMS).
    """
    issued = _issued(alert)
    try:
        created = datetime.fromisoformat(str(contact.get("created")))
    except (TypeError, ValueError):
        return False
    if created.tzinfo is None:
        created = created.replace(tzinfo=PHT)
    return issued is not None and issued < created


def _failed_attempts(alert_id, contact_id, channel):
    cutoff = datetime.now(PHT) - timedelta(seconds=ATTEMPT_WINDOW)
    row = db.one("SELECT COUNT(*) AS n FROM alert_deliveries WHERE alert_id = ? AND contact_id = ? "
                 "AND channel = ? AND status = 'failed' AND created > ?",
                 (alert_id, contact_id, channel, cutoff.isoformat()))
    return int(row["n"]) if row else 0


def _record(alert, contact, status, detail=""):
    with db.tx() as con:
        con.execute(
            "INSERT INTO alert_deliveries (id, alert_id, alert_title, contact_id, user_id, channel, "
            "status, detail, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (secrets.token_hex(8), str(alert.get("id") or ""), str(alert.get("title") or "")[:200],
             contact["id"], contact["user_id"], contact["channel"], status, str(detail)[:300],
             datetime.now(PHT).isoformat()),
        )


# ----------------------------------------------------------------------
# Dispatch
# ----------------------------------------------------------------------
def dispatch_once(feed=None, contacts=None, email_sender=None, sms_sender=None):
    """Send every eligible active alert to every configured contact once.

    The optional arguments make the function easy to test without network access.
    Returns a small summary dict.
    """
    email_sender = email_sender or delivery.send_email
    sms_sender = sms_sender or delivery.send_sms
    feed = alerts.current_feed() if feed is None else feed
    contacts = _contacts() if contacts is None else contacts
    items = [a for a in feed if eligible(a) and _fresh(a)]

    summary = {"considered": len(items), "contacts": len(contacts), "sent": 0, "failed": 0, "skipped": 0}
    if not items or not contacts:
        _remember(summary)
        return summary
    if not _lock.acquire(blocking=False):
        summary["skipped"] = 1
        summary["busy"] = True
        return summary

    try:
        stop = False
        for alert in items:
            subject, body = _message(alert)
            for contact in contacts:
                channel = contact.get("channel")
                if channel not in ("email", "sms") or not delivery.channel_configured(channel):
                    summary["skipped"] += 1
                    continue
                if not alerts.applies_to(alert, contact.get("barangay")):   # aimed at other barangays
                    summary["skipped"] += 1
                    continue
                if _posted_before_contact(alert, contact):
                    summary["skipped"] += 1
                    continue
                if _already_sent(alert.get("id"), contact["id"], channel):
                    summary["skipped"] += 1
                    continue
                if _failed_attempts(alert.get("id"), contact["id"], channel) >= MAX_ATTEMPTS:
                    summary["skipped"] += 1
                    continue
                try:
                    if channel == "email":
                        email_sender(contact["contact"], subject, body)
                    else:
                        sms_sender(contact["contact"], body)
                    _record(alert, contact, "sent")
                    summary["sent"] += 1
                except delivery.DeliveryError as exc:
                    _record(alert, contact, "failed", str(exc))
                    summary["failed"] += 1
                except Exception as exc:       # a bad gateway must not stop the other contacts
                    log.warning("alert delivery failed", exc_info=True)
                    _record(alert, contact, "failed", str(exc))
                    summary["failed"] += 1
                if summary["sent"] + summary["failed"] >= MAX_PER_RUN:
                    stop = True
                    break
            if stop:
                break
    finally:
        _lock.release()

    _remember(summary)
    if summary["sent"] or summary["failed"]:
        log.info("alert dispatch: %s", summary)
    return summary


def _remember(summary):
    with _lock:
        _last_run.update(summary, at=datetime.now(PHT).isoformat())


def _loop():
    time.sleep(5)
    while True:
        try:
            dispatch_once()
        except Exception:                  # a database hiccup must not kill the thread
            log.warning("alert dispatch check failed", exc_info=True)
        time.sleep(max(15.0, POLL))


def start():
    """Start the background dispatch check once."""
    global _started
    with _start_lock:
        if _started:
            return
        _started = True
    threading.Thread(target=_loop, daemon=True).start()
    print(f"SMS/email alert dispatch: checking every {max(15.0, POLL):.0f} s "
          f"(email {'ON' if delivery.email_configured() else 'OFF'}, "
          f"SMS {'ON' if delivery.sms_configured() else 'OFF'})")


# ----------------------------------------------------------------------
# Routes
# ----------------------------------------------------------------------
def _valid_contact(body):
    name = " ".join(str(body.get("name") or "").split())[:80]
    contact = auth.normalize_contact(body.get("contact"))
    channel = str(body.get("channel") or "").strip().lower()
    if not 1 <= len(name) <= 80:
        return None, "Enter a name for this contact."
    if not contact:
        return None, "Enter a valid email or Philippine mobile number (for example 0917 123 4567)."
    if channel not in ("", "email", "sms"):
        return None, "Choose email, SMS or automatic detection."
    if not channel:
        channel = "email" if "@" in contact else "sms"
    if channel == "email" and not auth.EMAIL.match(contact):
        return None, "That is not a valid email address."
    if channel == "sms" and not re.fullmatch(r"09\d{9}", contact):
        return None, "That is not a valid Philippine mobile number."
    if not body.get("consent"):
        return None, "Confirm that you have this person's permission to send them emergency alerts."
    return {"name": name, "contact": contact, "channel": channel}, None


def init_app(app):
    @app.get("/api/alert-delivery/status")
    def api_delivery_status():
        return jsonify(channels=delivery.status(), last_run=_last_run,
                       interval_seconds=max(15.0, POLL),
                       rule="Only official evacuation orders and local-government advisories are sent.")

    @app.get("/api/me/alert-contacts")
    def api_alert_contacts():
        user = auth.current_user()
        if not user:
            return jsonify(error="Log in to manage your alert contacts."), 401
        return jsonify(contacts=_contacts_for(user["id"]), channels=delivery.status())

    @app.post("/api/me/alert-contacts")
    def api_alert_contact_add():
        user = auth.current_user()
        if not user:
            return jsonify(error="Log in to add alert contacts."), 401
        body = request.get_json(silent=True) or {}
        clean, error = _valid_contact(body)
        if error:
            return jsonify(error=error), 400
        row = db.one("SELECT COUNT(*) AS n FROM alert_contacts WHERE user_id = ?", (user["id"],))
        if row and int(row["n"]) >= MAX_CONTACTS:
            return jsonify(error=f"You can add up to {MAX_CONTACTS} contacts. Remove one first."), 400
        contact = {"id": secrets.token_hex(6), "user_id": user["id"], "name": clean["name"],
                   "contact": clean["contact"], "channel": clean["channel"],
                   "consent": datetime.now(PHT).isoformat(), "created": datetime.now(PHT).isoformat()}
        try:
            with db.tx() as con:
                con.execute("INSERT INTO alert_contacts (id, user_id, name, contact, channel, consent, created) "
                            "VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (contact["id"], contact["user_id"], contact["name"], contact["contact"],
                             contact["channel"], contact["consent"], contact["created"]))
        except db.IntegrityError:
            return jsonify(error="That contact is already on your list."), 409
        return jsonify(contact=_public(contact), channels=delivery.status()), 201

    @app.delete("/api/me/alert-contacts/<cid>")
    def api_alert_contact_delete(cid):
        user = auth.current_user()
        if not user:
            return jsonify(error="Log in to manage your alert contacts."), 401
        with db.tx() as con:
            cur = con.execute("DELETE FROM alert_contacts WHERE id = ? AND user_id = ?", (cid, user["id"]))
            if cur.rowcount == 0:
                return jsonify(error="Unknown contact."), 404
        return jsonify(removed=cid)

    @app.post("/api/me/alert-contacts/<cid>/test")
    def api_alert_contact_test(cid):
        user = auth.current_user()
        if not user:
            return jsonify(error="Log in to send a test message."), 401
        contact = db.one("SELECT * FROM alert_contacts WHERE id = ? AND user_id = ?", (cid, user["id"]))
        if not contact:
            return jsonify(error="Unknown contact."), 404
        contact = dict(contact)
        if not delivery.channel_configured(contact["channel"]):
            hint = delivery.status()[contact["channel"]]["hint"]
            return jsonify(error=hint), 503
        now = time.time()
        with _test_lock:
            if now - _test_sent.get(user["id"], 0) < TEST_COOLDOWN:
                return jsonify(error="A test was sent recently. Wait a few minutes before trying again."), 429
            _test_sent[user["id"]] = now
        subject = "Test alert from Lilikas na ga?"
        body = ("This is a test message from Lilikas na ga?. You will receive only official evacuation "
                "orders and local-government advisories at this contact. No action is needed.")
        try:
            if contact["channel"] == "email":
                delivery.send_email(contact["contact"], subject, body)
            else:
                delivery.send_sms(contact["contact"], body)
        except delivery.DeliveryError as exc:
            return jsonify(error=str(exc)), 502
        return jsonify(ok=True, channel=contact["channel"], contact=contact["contact"])

    @app.get("/api/me/alert-deliveries")
    def api_alert_deliveries():
        user = auth.current_user()
        if not user:
            return jsonify(error="Log in to see your alert history."), 401
        rows = db.query(
            "SELECT d.*, c.name AS contact_name, c.contact AS contact_address "
            "FROM alert_deliveries d JOIN alert_contacts c ON c.id = d.contact_id "
            "WHERE d.user_id = ? ORDER BY d.created DESC LIMIT 20", (user["id"],))
        return jsonify(deliveries=[dict(row) for row in rows])

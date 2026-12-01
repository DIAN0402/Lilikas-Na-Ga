"""Email and SMS delivery for automated alerts.

Email uses Python's standard SMTP client. SMS uses a generic webhook (the
simplest way to connect a local gateway), textbee (open source; free plan
sends through an Android phone's own SIM) or Twilio's REST API. No extra
Python package is needed.

Settings (environment variables / backend/.env):

    SMTP_HOST            SMTP server, for example smtp.gmail.com
    SMTP_PORT            default 587 (465 is treated as implicit TLS)
    SMTP_USER            login name, usually the full email address
    SMTP_PASSWORD        app password or SMTP password
    SMTP_FROM            From address (defaults to SMTP_USER)
    SMTP_FROM_NAME       optional display name (default "Lilikas na ga?")
    SMTP_TLS             on|off, default on (STARTTLS on port 587)
    SMTP_SSL             on|off, default on for port 465

    SMS_WEBHOOK_URL      POST {"to", "message", ...} to your SMS gateway
    SMS_WEBHOOK_TOKEN    optional bearer token for that webhook

    TEXTBEE_API_KEY      textbee.dev API key (free plan: 50 SMS/day)
    TEXTBEE_DEVICE_ID    optional Android device id to send from
    TEXTBEE_BASE_URL     optional, default https://api.textbee.dev/api/v1

    TWILIO_ACCOUNT_SID   used when no webhook or textbee key is set
    TWILIO_AUTH_TOKEN
    TWILIO_FROM_NUMBER

Secrets stay on the server. The status returned to the browser never includes
a password, token or full SMTP host.
"""
import base64
import json
import os
import smtplib
import ssl
import urllib.error
import urllib.parse
import urllib.request
from email.message import EmailMessage
from email.utils import formataddr

TIMEOUT = 15


class DeliveryError(Exception):
    """A message could not be sent. The text is safe to show to the user."""


def _env(name, default=""):
    return os.environ.get(name, default).strip()


def _flag(name, default=False):
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() not in ("off", "0", "false", "no", "")


# ----------------------------------------------------------------------
# Configuration
# ----------------------------------------------------------------------
def smtp_settings():
    host = _env("SMTP_HOST")
    port = int(_env("SMTP_PORT", "465" if _flag("SMTP_SSL", False) else "587") or 587)
    user = _env("SMTP_USER")
    password = _env("SMTP_PASSWORD")
    sender = _env("SMTP_FROM") or user
    name = _env("SMTP_FROM_NAME", "Lilikas na ga?")
    use_ssl = _flag("SMTP_SSL", port == 465)
    use_tls = _flag("SMTP_TLS", not use_ssl)
    return {"host": host, "port": port, "user": user, "password": password,
            "from": sender, "name": name, "ssl": use_ssl, "tls": use_tls}


def email_configured():
    cfg = smtp_settings()
    return bool(cfg["host"] and cfg["from"])


def twilio_settings():
    return {"sid": _env("TWILIO_ACCOUNT_SID"), "token": _env("TWILIO_AUTH_TOKEN"),
            "from": _env("TWILIO_FROM_NUMBER")}


def textbee_settings():
    return {"key": _env("TEXTBEE_API_KEY"),
            "device": _env("TEXTBEE_DEVICE_ID"),
            "base": _env("TEXTBEE_BASE_URL", "https://api.textbee.dev/api/v1").rstrip("/")}


def sms_configured():
    if _env("SMS_WEBHOOK_URL") or _env("TEXTBEE_API_KEY"):
        return True
    t = twilio_settings()
    return bool(t["sid"] and t["token"] and t["from"])


def channel_configured(channel):
    return email_configured() if channel == "email" else sms_configured() if channel == "sms" else False


def status():
    """Safe status for the browser: whether each channel can send, and what to set."""
    email_ok = email_configured()
    sms_ok = sms_configured()
    if _env("SMS_WEBHOOK_URL"):
        sms_provider = "Webhook"
    elif _env("TEXTBEE_API_KEY"):
        sms_provider = "textbee"
    else:
        sms_provider = None
    return {
        "email": {
            "configured": email_ok,
            "provider": "SMTP" if email_ok else None,
            "hint": None if email_ok else
            "Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and SMTP_FROM in backend/.env, then restart the backend.",
        },
        "sms": {
            "configured": sms_ok,
            "provider": sms_provider,
            "hint": None if sms_ok else
            "Set TEXTBEE_API_KEY for the free textbee plan"
            "then restart the backend.",
        },
    }


# ----------------------------------------------------------------------
# Email
# ----------------------------------------------------------------------
def send_email(to, subject, body):
    """Send one plain-text email. Raises DeliveryError with a safe message."""
    if not email_configured():
        raise DeliveryError("Email delivery is not set up yet. Add the SMTP settings to backend/.env.")
    cfg = smtp_settings()
    msg = EmailMessage()
    msg["From"] = formataddr((cfg["name"], cfg["from"]))
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)

    server = None
    try:
        context = ssl.create_default_context()
        if cfg["ssl"]:
            server = smtplib.SMTP_SSL(cfg["host"], cfg["port"], timeout=TIMEOUT, context=context)
        else:
            server = smtplib.SMTP(cfg["host"], cfg["port"], timeout=TIMEOUT)
            server.ehlo()
            if cfg["tls"]:
                server.starttls(context=context)
                server.ehlo()
        if cfg["user"]:
            server.login(cfg["user"], cfg["password"])
        server.send_message(msg)
    except smtplib.SMTPAuthenticationError as exc:
        raise DeliveryError("The email server rejected the login. Check SMTP_USER and SMTP_PASSWORD.") from exc
    except smtplib.SMTPRecipientsRefused as exc:
        raise DeliveryError("The email server refused this recipient address.") from exc
    except (smtplib.SMTPException, OSError, TimeoutError) as exc:
        raise DeliveryError(f"Email could not be sent: {exc}") from exc
    finally:
        if server is not None:
            try:
                server.quit()
            except Exception:
                pass


# ----------------------------------------------------------------------
# SMS
# ----------------------------------------------------------------------
def _e164_ph(number):
    digits = "".join(ch for ch in str(number) if ch.isdigit() or ch == "+")
    if digits.startswith("+"):
        return digits
    if digits.startswith("63"):
        return "+" + digits
    if digits.startswith("0"):
        return "+63" + digits[1:]
    return "+63" + digits


def _textbee_error(exc):
    """A safe DeliveryError for one textbee HTTP status."""
    if exc.code == 401:
        return DeliveryError("textbee rejected the API key. Check TEXTBEE_API_KEY in backend/.env.")
    if exc.code == 429:
        return DeliveryError("textbee's daily or monthly free-plan limit is used up. "
                             "Messages will resume when the limit resets.")
    if exc.code == 400:
        return DeliveryError("textbee could not queue this message. Check TEXTBEE_DEVICE_ID "
                             "and that the Android phone is online.")
    return DeliveryError(f"textbee returned HTTP {exc.code}.")


def send_sms(to, body):
    """Send one SMS through the configured webhook, textbee or Twilio. Raises DeliveryError."""
    webhook = _env("SMS_WEBHOOK_URL")
    if webhook:
        payload = {
            "to": to,
            "to_e164": _e164_ph(to),
            "message": body,
            "sender": "Lilikas na ga?",
        }
        headers = {"Content-Type": "application/json", "Accept": "application/json",
                   "User-Agent": "LilikasNaGa/1.0"}
        token = _env("SMS_WEBHOOK_TOKEN")
        if token:
            headers["Authorization"] = "Bearer " + token
        req = urllib.request.Request(webhook, data=json.dumps(payload).encode("utf-8"),
                                     headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                resp.read(4096)
        except urllib.error.HTTPError as exc:
            raise DeliveryError(f"The SMS gateway returned HTTP {exc.code}.") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise DeliveryError(f"The SMS gateway could not be reached: {exc}") from exc
        return

    tb = textbee_settings()
    if tb["key"]:
        payload = {"recipients": [_e164_ph(to)], "message": body}
        if tb["device"]:
            payload["deviceId"] = tb["device"]
        req = urllib.request.Request(tb["base"] + "/gateway/send-sms",
                                     data=json.dumps(payload).encode("utf-8"), method="POST",
                                     headers={"Content-Type": "application/json",
                                              "Accept": "application/json",
                                              "x-api-key": tb["key"],
                                              "User-Agent": "LilikasNaGa/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                resp.read(4096)
        except urllib.error.HTTPError as exc:
            raise _textbee_error(exc) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise DeliveryError(f"textbee could not be reached: {exc}") from exc
        return

    t = twilio_settings()
    if not (t["sid"] and t["token"] and t["from"]):
        raise DeliveryError("SMS delivery is not set up yet. Add SMS_WEBHOOK_URL, TEXTBEE_API_KEY "
                            "or Twilio settings to backend/.env.")

    url = f"https://api.twilio.com/2010-04-01/Accounts/{t['sid']}/Messages.json"
    form = urllib.parse.urlencode({"To": _e164_ph(to), "From": t["from"], "Body": body}).encode()
    auth = base64.b64encode(f"{t['sid']}:{t['token']}".encode()).decode()
    req = urllib.request.Request(url, data=form, method="POST", headers={
        "Authorization": "Basic " + auth,
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
        "User-Agent": "LilikasNaGa/1.0",
    })
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            resp.read(4096)
    except urllib.error.HTTPError as exc:
        raise DeliveryError(f"Twilio returned HTTP {exc.code}. Check the account and sender number.") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise DeliveryError(f"Twilio could not be reached: {exc}") from exc

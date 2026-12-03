"""Natural Tagalog speech for Lilikas Assist ("Read answers aloud").

Browsers and most computers have no Filipino voice, so Filipino answers are turned into audio here with ElevenLabs
(https://elevenlabs.io, free plan, no card). English answers still use the browser's own voice to save the free
allowance. Without a key the website quietly falls back to the browser voice.

Settings (backend/.env):
    ELEVENLABS_API_KEY    the key (Developers > API keys). Secret: only in .env, never on GitHub.
    ELEVENLABS_VOICE_ID   which voice (default: one of ElevenLabs' stock voices)
    ELEVENLABS_MODEL      default eleven_multilingual_v2 (clearest Filipino pronunciation; eleven_flash_v2_5 is faster/cheaper)
"""
import hashlib
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from collections import OrderedDict

from flask import Response, jsonify, request

API = "https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_64"
MAX_CHARS = 700
_cache = OrderedDict()          # text hash -> mp3 bytes; the same answer is never paid for twice
_lock = threading.Lock()
_rate = {}
STATUS = {"last_error": None, "last_ok": None}


def key():
    return os.environ.get("ELEVENLABS_API_KEY", "").strip()


def enabled():
    return bool(key())


def _clean(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()[:MAX_CHARS]


def _too_many(ip, limit=120, window=600):   # counts pieces: one long answer is 2-4 pieces
    now = time.time()
    with _lock:
        recent = [t for t in _rate.get(ip, []) if now - t < window]
        if len(recent) >= limit:
            _rate[ip] = recent
            return True
        _rate[ip] = recent + [now]
        if len(_rate) > 2000:
            _rate.clear()
    return False


def speak(text, lang="fil"):
    """MP3 bytes for this text. Raises RuntimeError with a short reason."""
    text = _clean(text)
    if not text:
        raise RuntimeError("nothing to say")
    voice = os.environ.get("ELEVENLABS_VOICE_ID", "").strip() or "JBFqnCBsd6RMkjVDRZzb"
    model = os.environ.get("ELEVENLABS_MODEL", "").strip() or "eleven_multilingual_v2"
    h = hashlib.sha256(f"{voice}|{model}|{lang}|{text}".encode()).hexdigest()
    with _lock:
        if h in _cache:
            _cache.move_to_end(h)
            return _cache[h]
    body = {"text": text, "model_id": model, "voice_settings": {"stability": 0.6, "similarity_boost": 0.8, "style": 0.0, "use_speaker_boost": True, "speed": 0.95}}
    if lang in ("fil", "en") and ("v2_5" in model or "v3" in model):
        body["language_code"] = lang
    req = urllib.request.Request(API.format(voice=voice), data=json.dumps(body).encode(),
                                 headers={"xi-api-key": key(), "Content-Type": "application/json", "Accept": "audio/mpeg", "User-Agent": "LilikasNaGa/2.0 (voice)"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            audio = resp.read()
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = json.loads(exc.read().decode()).get("detail", "")
            detail = detail.get("message", "") if isinstance(detail, dict) else str(detail)
        except Exception:
            pass
        msg = {401: "the ElevenLabs key was rejected", 402: "the free ElevenLabs credits are used up",
               429: "ElevenLabs is busy (rate limit)"}.get(exc.code, f"ElevenLabs error {exc.code}")
        STATUS["last_error"] = (msg + (f": {detail}" if detail else ""))[:200]
        raise RuntimeError(STATUS["last_error"]) from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        STATUS["last_error"] = f"could not reach ElevenLabs: {exc}"
        raise RuntimeError(STATUS["last_error"]) from exc
    STATUS.update(last_error=None, last_ok=time.time())
    with _lock:
        _cache[h] = audio
        while len(_cache) > 60:
            _cache.popitem(last=False)
    return audio


def init_app(app):
    @app.get("/api/assist/speak")
    def api_speak_status():
        return jsonify(enabled=enabled(), provider="elevenlabs" if enabled() else None, last_error=STATUS["last_error"])

    @app.post("/api/assist/speak")
    def api_speak():
        if not enabled():
            return jsonify(error="No speech key on the server. The browser voice is used instead."), 503
        if _too_many(request.remote_addr or "?"):
            return jsonify(error="Too many voice answers for now."), 429
        b = request.get_json(silent=True) or {}
        try:
            audio = speak(b.get("text"), "en" if b.get("lang") == "en" else "fil")
        except RuntimeError as exc:
            return jsonify(error=str(exc)), 502
        return Response(audio, mimetype="audio/mpeg", headers={"Cache-Control": "no-store"})

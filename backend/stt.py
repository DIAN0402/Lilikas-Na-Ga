"""Speech to text for Lilikas Assist: the browser records what the person says and this turns it into text with
Whisper on Groq (the same Groq key as the AI). Whisper understands Tagalog, English and Taglish far better than
browsers' built-in recognition, and it works in every browser (Safari has no Filipino recognition at all).

Settings (backend/.env):
    GROQ_API_KEY     optional; when AI_PROVIDER=groq the AI_API_KEY is used
    STT_MODEL        default whisper-large-v3 (best for Tagalog); whisper-large-v3-turbo is faster
"""
import json
import os
import secrets
import time
import threading
import urllib.error
import urllib.request

from flask import jsonify, request

URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MAX_BYTES = 10 * 1024 * 1024
PROMPT = ("Ang tao ay nagsasalita sa Tagalog, English o Taglish tungkol sa baha, bagyo, lindol o paglikas sa "
          "Batangas City. Halimbawa: Baha na po dito, hanggang tuhod na. Saan ang evacuation center?")
_rate, _lock = {}, threading.Lock()
STATUS = {"last_error": None}


def key():
    if os.environ.get("GROQ_API_KEY", "").strip():
        return os.environ["GROQ_API_KEY"].strip()
    if os.environ.get("AI_PROVIDER", "").strip().lower() == "groq":
        return os.environ.get("AI_API_KEY", "").strip()
    return ""


def _too_many(ip, limit=40, window=600):
    now = time.time()
    with _lock:
        recent = [t for t in _rate.get(ip, []) if now - t < window]
        if len(recent) >= limit:
            _rate[ip] = recent
            return True
        _rate[ip] = recent + [now]
    return False


def transcribe(audio, filename, mime):
    boundary = "----lilikas" + secrets.token_hex(8)
    fields = {"model": os.environ.get("STT_MODEL", "whisper-large-v3"), "response_format": "json",
              "temperature": "0", "prompt": PROMPT}
    body = b""
    for k, v in fields.items():
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\n'
             f"Content-Type: {mime}\r\n\r\n").encode() + audio + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(URL, data=body, headers={"Authorization": f"Bearer {key()}", "User-Agent": "LilikasNaGa/2.0 (speech)",
                                                          "Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(req, timeout=40) as resp:
            text = json.loads(resp.read().decode("utf-8")).get("text", "")
    except urllib.error.HTTPError as exc:
        try:
            print("Speech to text error:", exc.code, exc.read()[:300])
        except Exception:
            pass
        STATUS["last_error"] = {401: "the Groq key was rejected", 413: "the recording is too long",
                                429: "speech service busy (rate limit)"}.get(exc.code, f"speech service error {exc.code}")
        raise RuntimeError(STATUS["last_error"]) from exc
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        STATUS["last_error"] = f"could not reach the speech service: {exc}"
        raise RuntimeError(STATUS["last_error"]) from exc
    STATUS["last_error"] = None
    text = " ".join(str(text).split())
    # Whisper sometimes "hears" the prompt or a stock phrase in near-silence; treat those as nothing heard
    if not text or text.lower().strip(" .!") in ("thank you", "thanks for watching", "salamat", "you") or text in PROMPT:
        return ""
    return text


def init_app(app):
    @app.get("/api/assist/transcribe")
    def api_stt_status():
        return jsonify(enabled=bool(key()), last_error=STATUS["last_error"])

    @app.post("/api/assist/transcribe")
    def api_stt():
        if not key():
            return jsonify(error="No speech-to-text key on the server."), 503
        if _too_many(request.remote_addr or "?"):
            return jsonify(error="Too many voice messages for now. Type instead, or wait a few minutes."), 429
        f = request.files.get("audio")
        if not f:
            return jsonify(error="No recording received."), 400
        audio = f.read(MAX_BYTES + 1)
        if not audio or len(audio) > MAX_BYTES:
            return jsonify(error="The recording is empty or too long."), 400
        mime = f.mimetype or "audio/webm"
        ext = ("mp4" if "mp4" in mime or "aac" in mime else "ogg" if "ogg" in mime else "wav" if "wav" in mime
               else "mp3" if "mpeg" in mime or "mp3" in mime else "webm")
        try:
            text = transcribe(audio, f"speech.{ext}", mime.split(";")[0])
        except RuntimeError as exc:
            return jsonify(error=str(exc)), 502
        return jsonify(text=text)

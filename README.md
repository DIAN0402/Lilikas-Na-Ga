# Lilikas na ga? · Batangas City hazard map, alerts & evacuation

A location-based disaster preparedness, early-warning and evacuation assistance web app, built first for Batangas City.
Hazard map, evacuation-center capacity, best-route planner, earthquake/storm/rain alerts, a household preparedness
checklist with a downloadable evacuation plan, SMS/email alerts, and **Lilikas Assist**: an AI helper residents can
chat with, talk to (voice in Tagalog, English or Taglish) and use to send reports.

The project has three independent parts: the **API** (backend), the **resident website**, and a **separate staff
admin site**. The two websites share no pages or files; both talk only to the API, and the API checks every staff
action.

```
Lilikas-Na-Ga/
├── backend/              Flask JSON API (Python), no web pages
│   ├── app.py            entry point: CORS, health check, registers every module's routes
│   ├── settings.py       file locations + .env loader + allowed website origins
│   ├── db.py             the database: Neon/PostgreSQL when DATABASE_URL is set, otherwise a local SQLite file
│   ├── ai_client.py      the AI model client (any OpenAI-compatible provider; Groq recommended)
│   ├── assist.py         Lilikas Assist: chat, guide picking, report drafting, translation, explanations, reports
│   ├── stt.py            speech to text for voice input (Whisper on Groq)
│   ├── tts.py            "Read answers aloud" in Tagalog (ElevenLabs; the browser voice is used without a key)
│   ├── overview.py       the Overview risk snapshot (/api/overview)
│   ├── weather.py        rainfall outlook from Open-Meteo, free, no key (/api/weather)
│   ├── hazard.py  batangas_risk.py  geo.py  build_layers.py     hazard lookups and map layers
│   ├── centers.py  routing.py                                   evacuation centers and best-route planner
│   ├── alerts.py         earthquake, storm and staff alerts (the Alerts feed)
│   ├── alert_dispatch.py  delivery.py                           SMS/email alert sending (background check)
│   ├── plans.py  plan_pdf.py  plan_map.py                       the evacuation plan PDF and its map
│   ├── auth.py           optional resident accounts + saved preferences
│   ├── staff.py          staff accounts, roles and log-ins for the admin site (separate from residents)
│   ├── admin_api.py      admin site data: overview numbers, residents per barangay, guide library edits
│   ├── data/             geo/ (hazard maps), layers/ (map layers), stores/ (guides + starting centers),
│   │                     hotlines.json (Batangas City hotlines), tiles/ (map tile cache, git-ignored)
│   ├── tests/            pytest suite (no network needed)
│   ├── requirements.txt  requirements-dev.txt
│   └── .env.example      template for backend/.env (your settings and keys; .env itself is git-ignored)
├── frontend/             the resident website (plain HTML/CSS/JS, no build step)
│   ├── index.html        public home        info.html     Overview/Map/Alerts/Preparedness info pages
│   ├── login.html  signup.html
│   ├── overview.html  map.html  alerts.html  preparedness.html
│   ├── location.html  route.html  share.html  alert-preferences.html      consent / confirmation screens
│   ├── methodology.html  data, methodology & privacy
│   ├── assets/css        theme.css (design tokens), app.css, pages.css, public.css
│   ├── assets/js         config.js (API address), core.js, shell.js, assist.js, mapkit.js, hotlines.js,
│   │                     public.js, pages/*.js
│   ├── assets/img        logo, photos and app screenshots exported from Figma (included in the repo)
│   ├── assets/vendor     Leaflet 1.9.4 (bundled, so maps work without a CDN)
│   └── sw.js             offline support for the website's own files
├── admin/                the STAFF admin site, its own website (plain HTML/CSS/JS, no build step)
│   ├── login.html        staff log in (first run: set up the first city admin with the admin key)
│   ├── index.html        Overview          reports.html   Lilikas Assist reports (verify, assign, notes)
│   ├── alerts.html       publish alerts    centers.html   hazard map + evacuation centers
│   ├── guides.html       guide library     staff.html     residents per barangay + staff accounts
│   ├── settings.html     my account, system status, capacity simulator
│   └── assets/           admin.css, config.js (API address), admin.js, pages/*.js, its own logo and Leaflet copy
├── serve.py              small static file server used by start.command (sends "no-cache" so browsers,
│                         Safari especially, always load the newest files)
└── start.command         one-click launcher for macOS
```

The UI follows the Figma file **"Lilikas na Ga?"** (Raleway + Lora, maroon/red/navy palette, dark sidebar app shell).

## Set up

You need **Python 3.10 or newer** and **Chrome or Edge** (the microphone works on `localhost`; once the site is
online it needs HTTPS).

1. **Get the code**, on the `Development` branch.
2. **Create your settings file:** copy `backend/.env.example` to `backend/.env`, then fill in what you have:
   - `DATABASE_URL`: the Neon connection string (see [Database](#database)). Leave it empty to use a local SQLite file.
   - `AI_API_KEY`: a free Groq key (see [Lilikas Assist and the AI](#lilikas-assist-and-the-ai)). Without it the
     app still works with simple rules, but chat, translation and voice-to-text are off.
   - `ELEVENLABS_API_KEY` (optional): a nicer Tagalog voice for "Read answers aloud".

   `backend/.env` holds passwords and keys. It is git-ignored: **never commit it, and never paste its values into
   the README, `.env.example`, screenshots or chat groups**. Send keys to teammates privately.

## Run it

**Mac:** double-click `start.command`. The first time, it creates `backend/.venv` and installs the packages. It then
starts the API (port 5000), the resident site (5173) and the admin site (5174), checks the AI, and opens the site.
If it asks for an AI key, paste it or press Enter to skip (it skips by itself after 20 seconds). Press **Ctrl+C** in
its window to stop everything.

**Windows, Linux, or by hand:** open three terminals in the project folder.

```bash
# 1. Backend API: http://127.0.0.1:5000
cd backend
pip install -r requirements.txt
python app.py              # prints the admin key, the database in use, and whether the AI is on
```

```bash
# 2. Resident website: http://127.0.0.1:5173
python serve.py 5173 frontend
```

```bash
# 3. Staff admin site: http://127.0.0.1:5174
python serve.py 5174 admin
```

(`python -m http.server 5173 --directory frontend` also works; `serve.py` just stops browsers from caching old files.)

Open the sites as **`http://127.0.0.1:5173`** and **`http://127.0.0.1:5174`**, not `localhost`: newer Chrome versions can
block a `localhost` page from calling the API at `127.0.0.1:5000`, which shows as "Can't reach the Lilikas server".

The startup lines tell you everything is connected:

```
Lilikas Assist AI: ON (…)                        or OFF, using simple rules
Database: Neon / PostgreSQL at ep-…neon.tech     or SQLite file …/backend/data/lilikas.db
API: http://127.0.0.1:5000/api/health   admin key: …
```

The websites call the API at the address in `frontend/assets/js/config.js` and `admin/assets/js/config.js`
(`API_BASE`, default `http://127.0.0.1:5000`). If you serve a website from a different address, add it to
`CORS_ORIGINS` (resident site) or `ADMIN_ORIGINS` (admin site) in `backend/.env`. For testing, one browser can be
pointed at another API with `?api=http://host:port` (remembered on that device).

### Staff admin site

The first time, the admin site shows **Set up the first admin**: paste the admin key printed by the backend, then
create your city admin account. After that, staff log in with their own email and password, and a city admin adds
other staff in **Residents & staff**. Roles: **City admin** (everything), **Alert officer** (alerts and guides),
**Barangay staff** and **Responder** (reports and centers; Barangay staff can post alerts only if a city admin turns
that on).

The admin key changes every time the backend starts unless you set `ADMIN_KEY=` in `backend/.env`. Keep it secret: it
can create the first admin and acts as a city admin for scripts and tests.

## Test it
```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
python -m pytest -q
```
Tests need no network, never write to `data/stores/`, and always use a fresh temporary SQLite database (never Neon
or `lilikas.db`).

## Lilikas Assist and the AI

`ai_client.py` talks to any OpenAI-compatible chat API. The project uses **Groq** (free key at
<https://console.groq.com>, no credit card); `backend/.env.example` is already set up for it:

```
AI_PROVIDER=groq
AI_API_KEY=            # your Groq key (starts with gsk_)
AI_MODEL=openai/gpt-oss-120b
```

Other providers work too: `AI_PROVIDER` can be `groq`, `nvidia`, `openai`, `openrouter`, `anthropic` or `ollama`
(local). If `AI_PROVIDER` is not set at all, the code falls back to `nvidia`. `AI_MODEL` and `AI_BASE_URL` override
the provider's defaults, and `ASSIST_AI=off` switches the AI off. The old `NVIDIA_API_KEY` / `NIM_BASE_URL` /
`NIM_MODEL` names still work.

What Lilikas Assist does:
- **Chat** (`/api/assist/chat`): answers questions using this server's live data (risk, rain, alerts, nearest
  center), the guide library and the official hotlines in `data/hotlines.json`. With Groq's `gpt-oss` models it can
  also check the web for news-type questions (`ASSIST_WEB=off` turns that off; `AI_WEB_MODEL` picks the model that
  browses, default `openai/gpt-oss-20b`).
- **Voice input** (`/api/assist/transcribe`): speech to text with Whisper on Groq, using the same Groq key
  (`GROQ_API_KEY` if you use a different provider for chat; `STT_MODEL`, default `whisper-large-v3`). Works in every
  browser, including Safari.
- **Read answers aloud** (`/api/assist/speak`): Tagalog speech from ElevenLabs when `ELEVENLABS_API_KEY` is set
  (`ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL`); otherwise the browser's own voice is used.
- **Translate** what a resident said between Filipino/Taglish and English (`/api/assist/translate`).
- **Fill in a report draft** from what the resident said. Every field is checked against fixed lists; emergency
  words are always caught by fixed rules.
- **Order guides** from the fixed library in `data/stores/guides.json`. It never writes new steps; unknown ids are dropped.
- **Explain a risk level** in plain English or Filipino (`/api/assist/explain`). The text is rejected if it reads
  like an order or adds numbers that were not in the evidence.
- If the AI is off, has no key, or fails, simple rules do the report, guide and explanation jobs, so the app always
  works. Chat, translation and voice-to-text need the AI.

`GET /api/assist/ai?check=1` makes one tiny real call and says whether the AI works (`start.command` runs it on start).

On the website, Assist also works with no signal: reports are kept in an on-device outbox and sent (once, thanks to
a `client_id`) when the connection returns, and the guide library is cached for the "Do this now" cards.

## Evacuation plan PDF and SMS/email alerts

The Preparedness page has a **Download safety plan** button. The backend builds a two-page A4 plan on demand
(`GET /api/plan.pdf`): page 1 has the header, who the plan is for, the recommended evacuation center (walk /
distance / spaces left) and a map styled like the hazard map page (OpenStreetMap streets, the city's
flood/landslide shading, the dashed boundary, faults, the walking route with alternatives, start and center pins,
an in-map legend, scale bar and north arrow); page 2 has the household checklist, why this center, emergency
numbers, what to do if the center cannot be reached, and notes lines.
Map tiles are downloaded from `tile.openstreetmap.org` with a contactable User-Agent and cached in
`backend/data/tiles` (git-ignored), so a place is fetched once; without a network the plan still downloads with the
hazard layers on a plain background.

Residents can save contacts for **SMS or email** alerts on **Alerts → Set up alert contacts**
(`alert-preferences.html`). Only two kinds of feed items are ever sent:

- an official evacuation order (`evac_order`), or
- a local-government advisory (category `local`, or a rain/flood post whose source names a local government unit).

Earthquake, storm and PAGASA rain-forecast items stay on the Alerts page and are never sent by SMS/email.
Earthquakes are only stored and shown when they can matter in Batangas City: magnitude 1.0+ within 30 km of the city
boundary, or 4.0+ within 100 km. Smaller or farther quakes are discarded.
Delivery is deduplicated per alert/contact/channel; a failed send is retried up to three times in six hours. A
contact only receives alerts posted after it was saved, so adding a contact never sends a backlog of older alerts
(or spends SMS quota on them). The background check runs every `ALERT_DISPATCH_INTERVAL` seconds (default 60) while
the backend runs, and skips alerts older than `ALERT_DISPATCH_MAX_AGE_HOURS` (default 24).

To turn delivery on, add one of these groups to `backend/.env`, then restart:

| Channel | Settings |
|---|---|
| Email (SMTP) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` (optional `SMTP_FROM_NAME`, `SMTP_SSL`, `SMTP_TLS`). Gmail needs an App Password |
| SMS webhook | `SMS_WEBHOOK_URL` and optional `SMS_WEBHOOK_TOKEN`; the backend POSTs JSON `{to, to_e164, message}` |
| SMS via textbee | `TEXTBEE_API_KEY`; optional `TEXTBEE_DEVICE_ID`, `TEXTBEE_BASE_URL`. Open source; sends through an Android phone's own SIM |
| SMS via Twilio | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` |

`GET /api/alert-delivery/status` shows which channels are ready without exposing any secret. Until a channel is
configured, the contact form still saves contacts and the test button explains what is missing.

### textbee (SMS without a carrier contract)

1. Register at <https://app.textbee.dev/register> and install the textbee app on an Android phone.
2. Pair the phone with the account, then copy the API key from the dashboard.
3. Put `TEXTBEE_API_KEY=<key>` in `backend/.env` and restart the backend.
4. On **Alerts → Set up alert contacts**, add an SMS contact and press **Send test**.

Alerts go to the mobile numbers saved in the `alert_contacts` table (the backend converts `09xxxxxxxxx` to
`+639xxxxxxxxx` for textbee). textbee's free plan has daily and monthly SMS limits (check the current numbers on
textbee's site); when they run out, sends fail with a clear message and resume after the reset. `TEXTBEE_DEVICE_ID`
picks a phone when the account has more than one.

## Database

Same tables, two ways to run them:

- **Neon (shared, online PostgreSQL)**: used when `DATABASE_URL` is set in `backend/.env`. Everyone on the team and
  the live site see the same accounts, reports, alerts and centers. Get the address from the Neon console: project
  **lilikas-na-ga** → **Connect** → **Copy snippet** (keep Connection pooling on), then put it after
  `DATABASE_URL=` in `backend/.env`, on one line, with no quotes. It contains a password: never put it in GitHub,
  the README or `.env.example`; send it to teammates privately. Teammates do not need a Neon account to use the
  database, only this line; invite them to the Neon organization (**People → Invite member**) only if they need the
  Neon console.
- **SQLite (local file)**: used when `DATABASE_URL` is empty: `backend/data/lilikas.db`, created automatically.
  Handy for working offline. Each computer has its own copy.

The backend's startup lines say which one it is using, and `/api/health` shows `"database": "postgresql"` or
`"sqlite"`. Tables are created automatically on first connect.

| Table | What it holds |
|---|---|
| `users` | Resident accounts: name, email or mobile number, password **hash** (never the password), saved preferences |
| `sessions` | Resident sign-ins (only a hash of each token is stored) |
| `reports` | Reports sent through Lilikas Assist |
| `alerts` | Earthquake alerts picked up and alerts posted by staff |
| `centers` | Evacuation centers with their latest numbers |
| `staff` | Admin site accounts: email, name, role, barangay, can post alerts, password **hash** |
| `staff_sessions` | Staff log-ins (only a hash of each token) |
| `guide_edits` | Guide library changes made on the admin site (laid over `data/stores/guides.json`) |
| `alert_contacts` | Saved SMS/email recipients per account (normalised address, channel, consent time) |
| `alert_deliveries` | One row per automated send attempt: alert, contact, channel, sent/failed, error detail |

- **First run on an empty database:** the starting centers in `data/stores/evacuation_centers.json` are copied in.
  Old `data/stores/reports.json` / `alerts.json` files, if any, are imported once (the files stay as a backup).
- **Personal data:** names, numbers, locations and health details. `lilikas.db` is git-ignored; keep the Neon
  password private, and give the Neon project only to people who need it.
- **Look inside:** Neon console → **Tables**; for SQLite, Android Studio's Database tool window or DB Browser for SQLite.
- **Start over (SQLite):** stop the backend and delete `backend/data/lilikas.db` (plus `-wal` / `-shm` next to it).
- All database access goes through `db.py`; each module (`auth.py`, `staff.py`, `assist.py`, `alerts.py`,
  `centers.py`, `admin_api.py`, `delivery.py`, `alert_dispatch.py`) keeps its own small store functions.

## Settings reference (`backend/.env`)

Everything is optional; the app runs with none of these set.

| Setting | What it does (default) |
|---|---|
| `DATABASE_URL` | Neon / PostgreSQL connection string (empty: local SQLite) |
| `DB_PATH` | Where the SQLite file lives (`backend/data/lilikas.db`) |
| `ADMIN_KEY` | Fixed admin key (a new random one at every start) |
| `CORS_ORIGINS` | Extra resident-site addresses allowed to call the API (`http://localhost:5173`, `http://127.0.0.1:5173`) |
| `ADMIN_ORIGINS` | Admin-site addresses allowed to call the API (`http://localhost:5174`, `http://127.0.0.1:5174`) |
| `HOST`, `PORT` | Where the API listens (`127.0.0.1`, `5000`) |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`, `AI_TIMEOUT` | The AI (see above; timeout 30 s) |
| `ASSIST_AI` | `off`: rules only, no AI (`on`) |
| `ASSIST_WEB`, `AI_WEB_MODEL` | Web look-ups in chat (`on`, `openai/gpt-oss-20b`) |
| `GROQ_API_KEY`, `STT_MODEL` | Voice-to-text key if chat uses another provider; Whisper model (`whisper-large-v3`) |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL` | Tagalog read-aloud voice (`eleven_multilingual_v2`) |
| `PHIVOLCS_API_URL`, `ALERT_INTERVAL` | Earthquake feed address (`http://localhost:3000`) and check interval (300 s) |
| `BAGYO_API_KEY`, `BAGYO_API_URL`, `STORM_INTERVAL` | Storm alerts from Bagyo (off without a key; `https://bagyo.io`; 300 s) |
| `OPEN_METEO_URL`, `RAIN_HEAVY_MM` | Weather service; what counts as heavy rain in 3 h (30 mm) |
| `OSRM_WALKING_URL`, `DRIVE_KMH` | Road routing service; driving speed estimate (30 km/h) |
| `SIM_INTERVAL` | Seconds between simulated center-capacity updates (5) |
| `ALERT_DISPATCH_INTERVAL`, `ALERT_DISPATCH_MAX_AGE_HOURS` | SMS/email check interval (60 s) and max alert age (24 h) |
| `SMTP_*`, `SMS_WEBHOOK_*`, `TEXTBEE_*`, `TWILIO_*` | SMS/email delivery (see the table above) |
| `SSL_CERT_FILE` | Custom certificate bundle, only if HTTPS calls fail on your network |

## API

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Backend, database, AI and alert-feed status |
| `GET /api/overview?lat&lon` | Risk level, rainfall (3 h + 7-day history/forecast), evacuation order, top alert, picked guides |
| `GET /api/weather?lat&lon` | Rain class now (No rain → Torrential), heaviest recent hour, next-24 h total, 7 days back + 7 ahead (Open-Meteo model data, not official PAGASA warnings) |
| `GET /api/assess?lat&lon[&hazards=flood,landslide,fault]` | Hazard levels at a point, and whether it is inside Batangas City (`inside_city`) |
| `GET /api/locate?q=` | Place name or `"lat, lon"` to coordinates |
| `GET /api/centers` | Centers with live numbers and hazard suitability |
| `GET /api/route?lat&lon[&mode=walking\|driving][&to=<id>][&need=Water,Toilets]` | Best center and road route |
| `GET /api/feed` | All alerts (earthquake, storm, staff) plus feed status |
| `GET /api/assist/context?lat&lon`, `GET /api/assist/guides` | Situation and safety guides |
| `POST /api/assist/chat` | Chat with Lilikas Assist |
| `POST /api/assist/transcribe`, `GET /api/assist/transcribe` | Voice to text (Whisper on Groq); GET shows whether it is available |
| `POST /api/assist/speak`, `GET /api/assist/speak` | Text to Tagalog speech (ElevenLabs); GET shows whether it is available |
| `POST /api/assist/draft-report`, `POST /api/assist/report`, `POST /api/assist/explain`, `POST /api/assist/translate` | Draft, submit, explain, translate |
| `GET /api/assist/ai[?check=1]` | Is the AI connected (`check=1` makes one tiny real call) |
| `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PUT /api/me/preferences` | Optional resident accounts (Bearer token) |
| `GET /api/plan.pdf?lat&lon&label[&checklist=id,id]` | Two-page evacuation plan PDF; the checklist of a signed-in account is used unless ids are passed |
| `GET /api/alert-delivery/status` | Which SMS/email channels are configured (no secrets) |
| `GET/POST /api/me/alert-contacts`, `DELETE /api/me/alert-contacts/<id>`, `POST /api/me/alert-contacts/<id>/test` | The signed-in resident's alert contacts |
| `GET /api/me/alert-deliveries` | Recent automated SMS/email attempts for the signed-in resident |
| `GET /layers/<name>.json` | Light map layers for the websites |
| `GET /api/staff/setup`, `POST /api/staff/setup`, `POST /api/staff/login`, `POST /api/staff/logout`, `GET /api/staff/me`, `POST /api/staff/password` | Staff log-in for the admin site (header `X-Staff-Token`) |
| Staff: `GET /api/admin/overview`, `GET /api/admin/city-risk`, `GET /api/admin/residents`, `GET /api/admin/reach`, `GET /api/admin/barangays` | Admin site numbers (residents only as counts) |
| Staff: `GET /api/admin/reports`, `POST /api/admin/reports/<id>` (status, assigned_to, note) | Report queue |
| Staff: `GET /api/admin/alerts`, `POST /api/admin/alerts`, `POST /api/admin/alerts/<id>/end`, `DELETE /api/admin/alerts/<id>` | Alerts (posting needs the Post alerts permission) |
| Staff: `POST /api/centers/<id>`, `POST /api/admin/centers`, `DELETE /api/centers/<id>`, `GET/POST /api/sim` | Evacuation centers and the capacity simulator |
| Staff: `GET/POST /api/admin/guides`, `PUT/DELETE /api/admin/guides/<id>` | Guide library (Alert officer or City admin) |
| Staff: `GET /api/admin/staff`, `POST /api/admin/staff`, `PUT /api/admin/staff/<id>` | Staff accounts (changes need City admin) |
| Staff: `GET /api/admin/assist/status`, `GET /api/admin/check` | AI status for staff; check a staff token or admin key |
| `X-Admin-Key: <admin key>` | Backup for scripts and tests; acts as a city admin |

## How things work
See `frontend/methodology.html` (also linked in the app footer) for the hazard tiers, the Overview risk rule, the
route scoring, the alert sources and the privacy notes.

## Not done yet / before real use
- **Hosting.** The app runs on your own computer. To let people open it on their phones, the websites and the API need
  to be hosted online (with HTTPS, which phones also need for the microphone), `config.js` must point to the online
  API, and `CORS_ORIGINS` / `ADMIN_ORIGINS` must allow the online site addresses.
- **Database care.** Neon's free plan has limits (storage, compute hours). Before real use: backups, a plan to delete
  old reports, and a separate Neon branch for testing so experiments do not touch real data.
- Residents sign in with email or mobile number and a password. Password reset needs an email/SMS service (not set up yet).
- Guides in `guides.json` are draft advice. Have the CDRRMO review them and mark them Verified in the admin site's Guide library.
- Evacuation centers are **sample data** and capacity is simulated (`centers.py`).
- Reports contain location and health details: add a consent notice, limit who can read them, delete old ones.
- Keep the admin key secret, set a fixed `ADMIN_KEY` for shared setups, and use HTTPS for anything public.
- The `?api=` override is for testing; remove or restrict it before a public launch so a shared link cannot point
  someone's browser at another server.
- SMS/email delivery needs real SMTP, SMS-gateway, textbee or Twilio credentials in `backend/.env`; without them the
  app saves contacts but reports the channel as not set up.
- Hazard results, routes and alerts are planning aids, not official advisories.

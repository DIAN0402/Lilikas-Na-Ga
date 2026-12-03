/* Where the admin site finds the backend API. No editing needed when you deploy:
   - opened from this computer (localhost / 127.0.0.1, e.g. start.command): the local backend on port 5000
   - opened anywhere else (the Vercel site): ONLINE_API below
   The admin site is its own website (port 5174 when you use start.command); it shares no files with frontend/.
   You can override the API once in the browser with  ?api=http://host:port  (remembered on this device). */
(() => {
const ONLINE_API = "https://lilikas-na-ga-backends.vercel.app";   // the backend's Vercel address
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === "file:";
window.LILIKAS_ADMIN_CONFIG = {
  API_BASE: local ? "http://127.0.0.1:5000" : ONLINE_API,
  CITY: { lat: 13.7565, lon: 121.0583 },
};
})();

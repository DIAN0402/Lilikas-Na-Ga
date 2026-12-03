/* Where the backend API lives. No editing needed when you deploy:
   - opened from this computer (localhost / 127.0.0.1, e.g. start.command): the local backend on port 5000
   - opened anywhere else (the Vercel site, a phone): ONLINE_API below
   You can also override it once in the browser with  ?api=http://host:port  (it is remembered on this device). */
(() => {
const ONLINE_API = "https://lilikas-na-ga-backends.vercel.app";   // the backend's Vercel address
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === "file:";
window.LILIKAS_CONFIG = {
  API_BASE: local ? "http://127.0.0.1:5000" : ONLINE_API,
  // Batangas City centre, used until the person picks a place or shares their location.
  DEFAULT_LOCATION: { lat: 13.7565, lon: 121.0583, label: "Batangas City", source: "default" },
  EMERGENCY_NUMBER: "911",
};
})();

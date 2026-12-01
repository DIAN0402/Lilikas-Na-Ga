/* Where the admin site finds the backend API.
   The admin site is its own website (port 5174 when you use start.command); it shares no files with frontend/.
   You can override the API once in the browser with  ?api=http://host:port  (remembered on this device). */
window.LILIKAS_ADMIN_CONFIG = {
  API_BASE: "https://lilikas-na-ga-backends.vercel.app",
  CITY: { lat: 13.7565, lon: 121.0583 },
};

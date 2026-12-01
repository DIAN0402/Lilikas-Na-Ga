/* Batangas City emergency hotlines, shown on Preparedness & emergency help and in the downloaded safety plan.
   Source: Batangas City Government, "Emergency Hotlines" (batangascity.gov.ph city government directory, updated
   30 March 2026). Keep in step with backend/data/hotlines.json (the AI chat reads that copy). Landlines are (043). */
window.LNG_HOTLINES = {
  source: "Batangas City Government website (batangascity.gov.ph), March 2026",
  groups: [
    { title: "Rescue and disaster", items: [
      { name: "City Disaster Risk Reduction and Management Office (CDRRMO)", note: "Rescue and disaster response · 24/7 · Brgy. Bolbok", number: "(043) 702-3902" },
      { name: "Mayor's Action Center hotline", note: "24/7 mobile", number: "0999-222-6626" },
      { name: "Mayor's Action Center", note: "Landline", number: "(043) 786-1920" },
    ] },
    { title: "Fire and police", items: [
      { name: "Bureau of Fire Protection (BFP) Batangas City", note: "Fire and rescue", number: "(043) 425-7163" },
      { name: "Philippine National Police (PNP) Batangas City", note: "Police", number: "(043) 702-1974" },
    ] },
    { title: "Medical", items: [
      { name: "Batangas Medical Center", note: "Hospital", number: "(043) 723-0911" },
      { name: "Nazareth Hospital", note: "Hospital", number: "(043) 723-4144" },
      { name: "City Health Office", note: "Health concerns", number: "(043) 723-8890" },
      { name: "Philippine Red Cross", note: "Batangas City", number: "0951-282-0000" },
    ] },
    { title: "Welfare and protection", items: [
      { name: "City Social Welfare and Development Office (CSWDO)", note: "Relief and evacuee assistance", number: "(043) 723-2357" },
      { name: "VAWC Batangas City", note: "Violence against women and children", number: "0956-826-7017" },
    ] },
  ],
};
// "(043) 702-3902" -> "tel:+63437023902", "0999-222-6626" -> "tel:+639992226626"
window.LNG_TEL = n => { const d = String(n).replace(/\D/g, ""); return "tel:" + (d.startsWith("0") ? "+63" + d.slice(1) : d); };

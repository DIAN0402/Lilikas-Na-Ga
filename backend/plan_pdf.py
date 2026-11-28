"""Build the two-page household evacuation plan PDF.

Page 1: the recommended evacuation center, the route map (same street/hazard
style as the hazard map page), and what to check before leaving.
Page 2: the household checklist, emergency numbers, what to bring, notes and
the sources used.

The PDF is generated on the server with fpdf2. Text is sanitised to Latin-1
because the built-in Helvetica font only supports that range. Every page says
the document is a planning aid, not an official evacuation order.
"""
import io
from datetime import datetime, timedelta, timezone

from fpdf import FPDF
from fpdf.enums import XPos, YPos

PHT = timezone(timedelta(hours=8))

# Design tokens, matching frontend/assets/css/theme.css
MAROON = (122, 23, 23)
CORAL = (240, 83, 58)
NAVY = (11, 37, 69)
SLATE = (95, 112, 131)
PINK = (253, 236, 236)
LINE = (243, 228, 228)
GREEN = (35, 118, 96)
AMBER = (147, 97, 22)
WHITE = (255, 255, 255)

PAGE_W, MARGIN = 210.0, 16.0
CONTENT_W = PAGE_W - 2 * MARGIN

# The six checklist steps, kept in step with frontend/assets/js/pages/preparedness.js
# and backend/auth.py CHECKLIST_IDS.
CHECKLIST = [
    ("water_food", "Pack drinking water and ready-to-eat food",
     "Include supplies for each person and any pets."),
    ("medicine", "Prepare medicine and a first-aid kit",
     "Keep prescriptions and essential medical items together."),
    ("power", "Charge phones and a power bank",
     "Add a flashlight, spare batteries and a whistle."),
    ("documents", "Protect important documents",
     "Use a waterproof pouch for copies and emergency contacts."),
    ("meeting_point", "Agree on a household meeting point",
     "Choose a safe place and write down a contact plan."),
    ("official_advice", "Review official advice and center options",
     "Confirm that a center is open, suitable and safe to reach."),
]

_REPLACEMENTS = {
    "\u2014": "-", "\u2013": "-", "\u2018": "'", "\u2019": "'",
    "\u201c": '"', "\u201d": '"', "\u2022": "-", "\u2026": "...",
    "\u00b7": "-", "\u00a0": " ", "\u2610": "[ ]", "\u2611": "[x]",
    "\u2612": "[x]", "\u2705": "[x]", "\u274c": "[ ]",
}


def clean(value):
    """Text the built-in Helvetica font can draw."""
    text = str(value if value is not None else "")
    for old, new in _REPLACEMENTS.items():
        text = text.replace(old, new)
    return text.encode("latin-1", "replace").decode("latin-1")


def _short(value, limit):
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else text[: limit - 3].rstrip() + "..."


class PlanPDF(FPDF):
    def __init__(self):
        super().__init__(orientation="P", unit="mm", format="A4")
        self.set_margins(MARGIN, 14, MARGIN)
        self.set_auto_page_break(auto=True, margin=15)
        self.alias_nb_pages()
        self.set_title("Household evacuation plan - Lilikas na ga?")
        self.set_author("Lilikas na ga?")
        self.set_subject("Evacuation route, household checklist and emergency numbers")
        self.set_creator("Lilikas na ga? backend")

    def footer(self):
        self.set_y(-13)
        self.set_draw_color(*LINE)
        self.set_line_width(0.3)
        self.line(MARGIN, self.get_y(), PAGE_W - MARGIN, self.get_y())
        self.set_y(-9)
        self.set_font("Helvetica", "", 7.2)
        self.set_text_color(*SLATE)
        self.cell(0, 4, text=clean("Planning aid only - always follow official instructions."))
        self.set_y(-9)
        self.cell(0, 4, text=clean(f"Page {self.page_no()} of {{nb}}"), align="R")


# ----------------------------------------------------------------------
# Drawing helpers
# ----------------------------------------------------------------------
def _band(pdf, title, subtitle):
    pdf.set_fill_color(*MAROON)
    pdf.rect(0, 0, PAGE_W, 20, style="F")
    pdf.set_fill_color(*CORAL)
    pdf.rect(0, 20, PAGE_W, 1.4, style="F")
    pdf.set_xy(MARGIN, 5)
    pdf.set_font("Helvetica", "B", 15)
    pdf.set_text_color(*WHITE)
    pdf.cell(0, 7, text=clean(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_xy(MARGIN, 12.5)
    pdf.set_font("Helvetica", "", 8.5)
    pdf.set_text_color(255, 236, 236)
    pdf.cell(0, 4, text=clean(subtitle))
    pdf.set_y(25)


def _section(pdf, title, gap=4.5):
    pdf.ln(gap)
    pdf.set_font("Helvetica", "B", 10.5)
    pdf.set_text_color(*MAROON)
    pdf.cell(0, 5, text=clean(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    y = pdf.get_y()
    pdf.set_draw_color(*LINE)
    pdf.set_line_width(0.3)
    pdf.line(MARGIN, y, PAGE_W - MARGIN, y)
    pdf.ln(2.4)


def _para(pdf, text, size=9.3, color=SLATE, h=4.6, style=""):
    pdf.set_x(MARGIN)
    pdf.set_font("Helvetica", style, size)
    pdf.set_text_color(*color)
    pdf.multi_cell(CONTENT_W, h, text=clean(text), new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _kv(pdf, key, value, key_w=42, size=9.3):
    pdf.set_x(MARGIN)
    pdf.set_font("Helvetica", "B", size)
    pdf.set_text_color(*SLATE)
    pdf.cell(key_w, 5, text=clean(key))
    pdf.set_font("Helvetica", "", size)
    pdf.set_text_color(*NAVY)
    pdf.multi_cell(CONTENT_W - key_w, 5, text=clean(value or "Not provided"),
                   new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _bullets(pdf, items, size=9.1, color=SLATE):
    for item in items:
        pdf.set_x(MARGIN)
        pdf.set_font("Helvetica", "B", size)
        pdf.set_text_color(*CORAL)
        pdf.cell(4, 4.7, text="-")
        pdf.set_font("Helvetica", "", size)
        pdf.set_text_color(*color)
        pdf.multi_cell(CONTENT_W - 4, 4.7, text=clean(_short(item, 230)),
                       new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _check_item(pdf, checked, title, detail):
    y = pdf.get_y()
    pdf.set_draw_color(*MAROON)
    pdf.set_line_width(0.4)
    pdf.rect(MARGIN, y + 0.8, 4.2, 4.2)
    if checked:
        pdf.set_draw_color(*GREEN)
        pdf.set_line_width(0.7)
        pdf.line(MARGIN + 0.8, y + 2.9, MARGIN + 1.8, y + 3.9)
        pdf.line(MARGIN + 1.8, y + 3.9, MARGIN + 3.7, y + 1.4)
    pdf.set_xy(MARGIN + 7, y)
    pdf.set_font("Helvetica", "B", 9.3)
    pdf.set_text_color(*NAVY)
    pdf.cell(CONTENT_W - 7, 4.7, text=clean(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_x(MARGIN + 7)
    pdf.set_font("Helvetica", "", 8.4)
    pdf.set_text_color(*SLATE)
    pdf.multi_cell(CONTENT_W - 7, 4.1, text=clean(detail), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.ln(1.4)


def _notes(pdf, count=4):
    top = pdf.get_y() + 2
    pdf.set_draw_color(*LINE)
    pdf.set_line_width(0.3)
    for i in range(count):
        y = top + i * 8
        pdf.line(MARGIN, y, PAGE_W - MARGIN, y)
    pdf.set_y(top + count * 8 + 1)


def _sketch(pdf, origin, best):
    """A simple drawn route if the map image could not be produced at all."""
    center = (best or {}).get("center") or {}
    y = pdf.get_y()
    pdf.set_fill_color(*PINK)
    pdf.set_draw_color(*LINE)
    pdf.rect(MARGIN, y, CONTENT_W, 70, style="DF")
    pdf.set_draw_color(*CORAL)
    pdf.set_line_width(1.6)
    pdf.line(MARGIN + 18, y + 52, MARGIN + CONTENT_W - 24, y + 18)
    pdf.set_fill_color(*GREEN)
    pdf.ellipse(MARGIN + 13, y + 47, 9, 9, style="F")
    pdf.set_fill_color(*MAROON)
    pdf.ellipse(MARGIN + CONTENT_W - 29, y + 13, 10, 10, style="F")
    pdf.set_font("Helvetica", "", 8.5)
    pdf.set_text_color(*SLATE)
    pdf.text(MARGIN + 26, y + 58, clean(f"Start: {origin[2]}"))
    pdf.text(MARGIN + 26, y + 12, clean(f"Center: {center.get('name') or 'see Alerts page'}"))
    pdf.set_y(y + 74)
    _para(pdf, "The street map could not be drawn this time. Use the map page for the live route.", size=8.2, h=4)


# ----------------------------------------------------------------------
# Pages
# ----------------------------------------------------------------------
def _center_details(pdf, best):
    _section(pdf, "Recommended evacuation center", gap=1.5)
    if not best:
        _para(pdf, "No open evacuation center could be recommended right now. Check the Alerts page, "
                   "call local officials, or go to the nearest open center once it is safe.", color=NAVY)
        return
    center = best.get("center") or {}
    status = str(center.get("status") or "unknown").capitalize()
    spaces = center.get("spaces")
    _kv(pdf, "Center", _short(center.get("name") or "Evacuation center", 90))
    _kv(pdf, "Status", f"{status}" + (f" - {spaces} spaces left" if spaces is not None else ""))
    _kv(pdf, "Walk", f"{float(best.get('duration_min') or 0):.0f} min, "
                     f"{float(best.get('distance_km') or 0):.1f} km")
    facilities = center.get("facilities") or []
    if facilities:
        _kv(pdf, "Facilities", ", ".join(str(f) for f in facilities[:4]))
    if center.get("contact"):
        _kv(pdf, "Center contact", _short(center["contact"], 90))


def _map(pdf, map_image, origin, best):
    _section(pdf, "Route map", gap=2.5)
    if map_image:
        y = pdf.get_y()
        pdf.image(io.BytesIO(map_image), x=MARGIN, y=y, w=CONTENT_W)
        pdf.set_y(y + CONTENT_W * 900 / 1400 + 1.2)
        _para(pdf, "OpenStreetMap streets with mapped flood and landslide areas, the walking route, "
                   "and start / evacuation-center markers. Always check the live map before leaving.",
              size=7.6, h=3.7)
    else:
        _sketch(pdf, origin, best)


def _before_you_leave(pdf, best):
    _section(pdf, "Before you leave", gap=2.5)
    items = []
    if best:
        items += list(best.get("reasons") or [])[:3]
        items += list(best.get("warnings") or [])[:3]
        exposure = best.get("route_exposure") or {}
        if exposure.get("flood", 0) >= 0.05:
            items.append(f"About {exposure['flood'] * 100:.0f}% of this route crosses mapped high flood hazard.")
        if exposure.get("landslide", 0) >= 0.05:
            items.append(f"About {exposure['landslide'] * 100:.0f}% of this route crosses mapped high landslide hazard.")
    else:
        items.append("No route is available from this location right now.")
    items += [
        "Check that the center is still open before you leave. Conditions can change quickly.",
        "Follow official instructions from local authorities and responders. They may direct you elsewhere.",
        "Bring water, medicine, documents, a phone, a power bank and a flashlight if you can.",
    ]
    _bullets(pdf, items)


def _page_one(pdf, user, origin, best, map_image, generated):
    _band(pdf, "Household evacuation plan", "Lilikas na ga?  -  Batangas City")
    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(*SLATE)
    who = f"Prepared for {_short(user.get('name'), 50)}  -  " if user else ""
    pdf.cell(0, 5, text=clean(f"{who}Area: {_short(origin[2], 60)}"),
             new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font("Helvetica", "", 8.5)
    pdf.cell(0, 4.5, text=clean(f"Generated {generated:%d %b %Y, %H:%M} PHT"),
             new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    _center_details(pdf, best)
    _map(pdf, map_image, origin, best)
    _before_you_leave(pdf, best)
    _section(pdf, "If you cannot reach this center", gap=3)
    _bullets(pdf, [
        "Choose another open center on the hazard map and check that it is safe to reach.",
        "Call 911 or your barangay assistance desk if you need help or the route is blocked.",
        "Never walk or drive through floodwater. Turn back and move to higher ground.",
    ], size=8.9)


def _page_two(pdf, user, checklist_ids, generated):
    _band(pdf, "Checklist and emergency numbers", "Keep this page with your go-bag and important documents")
    _para(pdf, "Work through the checklist with everyone in your household. Tick each step when it is done. "
               "The plan is a guide, not an official evacuation order.", size=9.2, h=4.5)

    _section(pdf, "Your household checklist", gap=3.5)
    done = set(checklist_ids or ())
    for key, title, detail in CHECKLIST:
        _check_item(pdf, key in done, title, detail)

    _section(pdf, "Emergency numbers", gap=3.5)
    _kv(pdf, "National hotline", "911")
    _kv(pdf, "City disaster office (CDRRMO)", "____________________________")
    _kv(pdf, "Barangay assistance desk", "____________________________")
    _kv(pdf, "Household meeting point", "____________________________")
    _kv(pdf, "Out-of-town contact", "____________________________")

    _section(pdf, "What to bring", gap=3.5)
    _bullets(pdf, [
        "Water, ready-to-eat food and any infant or pet supplies.",
        "Medicine, first-aid kit, glasses and hearing aids.",
        "IDs, insurance papers and copies of important documents in a waterproof pouch.",
        "Phone, charger, power bank, flashlight, batteries and a whistle.",
    ], size=8.9)

    _section(pdf, "Notes", gap=3.5)
    _notes(pdf, 4)
    _para(pdf, "Tell someone in your household where you went and when you left.", size=8.2, h=4)

    _section(pdf, "About this plan", gap=3)
    _para(pdf, f"Generated {generated:%d %b %Y, %H:%M} PHT for {user.get('name') if user else 'a household'}. "
               "Route and center ranking use the same routing and hazard data as the website. "
               "Street tiles are from OpenStreetMap contributors. Hazard layers are planning data, not a live "
               "flood or landslide forecast. Always follow official instructions.", size=7.6, h=3.6)


# ----------------------------------------------------------------------
# Entry point
# ----------------------------------------------------------------------
def build(user=None, origin=None, plan=None, map_image=None, checklist_ids=None, generated=None):
    """The two-page PDF as bytes.

    user            the signed-in account ({name, contact}) or None
    origin          (lat, lon, label) of the starting point
    plan            the dict returned by routing.plan(...)
    map_image       JPEG/PNG bytes from plan_map.render(), or None for a drawn sketch
    checklist_ids   ids of the household steps already ticked
    generated       timezone-aware datetime (defaults to now in Philippine Time)
    """
    origin = origin or (13.7565, 121.0583, "Batangas City")
    routes = (plan or {}).get("routes") or []
    best = next((r for r in routes if r.get("recommended")), routes[0] if routes else None)
    generated = generated or datetime.now(PHT)

    pdf = PlanPDF()
    pdf.add_page()
    _page_one(pdf, user, origin, best, map_image, generated)
    pdf.add_page()
    _page_two(pdf, user, checklist_ids, generated)
    return bytes(pdf.output())

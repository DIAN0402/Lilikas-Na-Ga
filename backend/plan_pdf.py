"""Build the two-page household evacuation plan PDF.

Page 1: the header band (LILIKAS NA GA? kicker, title, generated date), who
the plan is for, the recommended evacuation center as a pink card with three
stat columns (walk / distance / spaces left), the route map, and a pointer to
page 2. Page 2: the household checklist, why this center, emergency numbers,
what to do if the center cannot be reached, and notes lines.

Text is sanitised to Latin-1 because the built-in Helvetica font only
supports that range. Every page says the document is a planning aid, not an
official evacuation order.

Geometry note: fpdf2 centres a line inside the cell, so the top of the text
lands at cell_y + h/2 - 0.77475 * size (points). _cell_y() inverts that, so
every block can be placed at the exact y measured from the reference design.
"""
import io
import re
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
KICKER = (255, 185, 170)      # the pale salmon LILIKAS NA GA? line
SUBTITLE = (255, 219, 211)    # the date line under the title
WHITE = (255, 255, 255)

PAGE_W, MARGIN = 210.0, 16.0
CONTENT_W = PAGE_W - 2 * MARGIN
MAP_Y = 110.30                # where the map image starts on page 1
MAP_H = CONTENT_W * 900 / 1400  # the map is rendered 1400x900

# The six checklist steps, kept in step with frontend/assets/js/pages/preparedness.js
# and backend/auth.py CHECKLIST_IDS.
CHECKLIST = [
    ("water_food", "Pack drinking water and ready-to-eat food",
     "For each person and any pets."),
    ("medicine", "Prepare medicine and a first-aid kit",
     "Keep prescriptions and essentials together."),
    ("power", "Charge phones and a power bank",
     "Add a flashlight, spare batteries and a whistle."),
    ("documents", "Protect important documents",
     "Use a waterproof pouch for copies and contacts."),
    ("meeting_point", "Agree on a household meeting point",
     "Choose a safe place and a contact plan."),
    ("official_advice", "Review official advice and center options",
     "Confirm the center is open and safe to reach."),
]

_REPLACEMENTS = {
    "\u2014": "-", "\u2013": "-", "\u2018": "'", "\u2019": "'",
    "\u201c": '"', "\u201d": '"', "\u2022": "-", "\u2026": "...",
    "\u00b7": "-", "\u00a0": " ", "\u2610": "[ ]", "\u2611": "[x]",
    "\u2612": "[x]", "\u2705": "[x]", "\u274c": "[ ]",
}

# The walk time is already in the card on page 1 and in the line above, so the
# routing reason that repeats it is left out of "Why this center".
_WALK_REASON = re.compile(r"^\d+ min, \d+\.\d+ km( \(estimate\))?$")


def clean(value):
    """Text the built-in Helvetica font can draw."""
    text = str(value if value is not None else "")
    for old, new in _REPLACEMENTS.items():
        text = text.replace(old, new)
    return text.encode("latin-1", "replace").decode("latin-1")


def _short(value, limit):
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else text[: limit - 3].rstrip() + "..."


def _cell_y(y0, h, size):
    """The set_y() that puts the top of a line of text at y0 (all in mm)."""
    return y0 - h / 2 + 0.27331 * size


class PlanPDF(FPDF):
    def __init__(self, generated=None):
        super().__init__(orientation="P", unit="mm", format="A4")
        self.generated = generated or datetime.now(PHT)
        self.set_margins(MARGIN, 14, MARGIN)
        self.set_auto_page_break(auto=False)
        self.alias_nb_pages()
        self.set_title("Household evacuation plan - Lilikas na ga?")
        self.set_author("Lilikas na ga?")
        self.set_subject("Evacuation center, route map, checklist and emergency numbers")
        self.set_creator("Lilikas na ga? backend")

    def footer(self):
        self.set_y(-17)
        self.set_draw_color(*LINE)
        self.set_line_width(0.3)
        self.line(MARGIN, self.get_y(), PAGE_W - MARGIN, self.get_y())
        self.set_y(-13.02)
        self.set_font("Helvetica", "", 7.5)
        self.set_text_color(*SLATE)
        self.set_x(MARGIN)
        self.cell(CONTENT_W * 0.7, 4,
                  text=clean("Planning aid only - always follow official instructions and local officials."))
        self.set_x(MARGIN + CONTENT_W * 0.7)
        self.cell(CONTENT_W * 0.3, 4, text=clean(f"Page {self.page_no()} of {{nb}}"), align="R")


# ----------------------------------------------------------------------
# Drawing helpers
# ----------------------------------------------------------------------
def _text_at(pdf, y0, h, size, text, color=NAVY, style="", x=MARGIN, width=CONTENT_W):
    """Write one block with the top of its first line at y0."""
    pdf.set_xy(x, _cell_y(y0, h, size))
    pdf.set_font("Helvetica", style, size)
    pdf.set_text_color(*color)
    pdf.multi_cell(width, h, text=clean(text), new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _band(pdf, kicker, title, subtitle, height, coral_h):
    """The maroon header with the coral rule under it."""
    pdf.set_fill_color(*MAROON)
    pdf.rect(0, 0, PAGE_W, height, style="F")
    pdf.set_fill_color(*CORAL)
    pdf.rect(0, height, PAGE_W, coral_h, style="F")
    if kicker:
        _text_at(pdf, 10.05, 3.5, 9, kicker, KICKER, "B")
        _text_at(pdf, 14.29, 12, 21, title, WHITE, "B")
        _text_at(pdf, 24.87, 5, 9.6, subtitle, SUBTITLE)
    else:
        _text_at(pdf, 5.01, 9, 11, title, WHITE, "B")


def _heading(pdf, text, cell_y):
    """A navy section heading; returns its cell_y so the flow can continue."""
    _text_at(pdf, cell_y - 0.28, 6, 12, text, NAVY, "B")
    return cell_y


def _bullet(pdf, text, cell_y, size=9.4, h=5.0):
    pdf.set_fill_color(*CORAL)
    pdf.rect(MARGIN + 0.61, cell_y + 1.55, 1.48, 1.48, style="F")   # the small coral square
    pdf.set_xy(MARGIN + 5, cell_y)
    pdf.set_font("Helvetica", "", size)
    pdf.set_text_color(*NAVY)
    pdf.multi_cell(CONTENT_W - 5, h, text=clean(_short(text, 200)),
                   new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _bullets(pdf, items, cell_y, pitch=5.40, size=9.4, h=5.0):
    """Draw bullets starting at cell_y; return the y where the block ends."""
    for item in items:
        _bullet(pdf, item, cell_y, size, h)
        cell_y += pitch
    return cell_y - pitch + h


def _kv(pdf, key, value, cell_y, value_color=NAVY, label_w=46.0, size=10.0, h=5.0):
    """One 'label  value' row; returns the next row's cell_y."""
    pdf.set_xy(MARGIN, cell_y)
    pdf.set_font("Helvetica", "B", size)
    pdf.set_text_color(*NAVY)
    pdf.cell(label_w, h, text=clean(key))
    pdf.set_xy(MARGIN + label_w, cell_y)
    pdf.set_font("Helvetica", "", size)
    pdf.set_text_color(*value_color)
    pdf.multi_cell(CONTENT_W - label_w, h, text=clean(value or "Not provided"),
                   new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    return cell_y + 5.01


def _check_item(pdf, x, y, width, checked, title, detail):
    """One checklist step: slate box, bold title, slate detail line."""
    pdf.set_draw_color(*SLATE)
    pdf.set_line_width(0.4)
    pdf.rect(x, y + 1.53, 4.2, 4.2)
    if checked:
        pdf.set_draw_color(*GREEN)
        pdf.set_line_width(0.7)
        pdf.line(x + 0.9, y + 3.4, x + 1.9, y + 4.4)
        pdf.line(x + 1.9, y + 4.4, x + 3.6, y + 2.0)
    pdf.set_xy(x + 6.5, y)
    pdf.set_font("Helvetica", "B", 9.2)
    pdf.set_text_color(*NAVY)
    pdf.multi_cell(width - 6.5, 4.9, text=clean(title),
                   new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_xy(x + 6.5, y + 4.49)
    pdf.set_font("Helvetica", "", 8.0)
    pdf.set_text_color(*SLATE)
    pdf.multi_cell(width - 6.5, 4.1, text=clean(detail),
                   new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _notes(pdf, cell_y, count=5, width=136.0):
    """The ruled notes lines under the Notes heading."""
    first = cell_y + 12.49
    pdf.set_draw_color(*LINE)
    pdf.set_line_width(0.3)
    for i in range(count):
        y = first + i * 9.0
        pdf.line(MARGIN, y, MARGIN + width, y)
    return first + (count - 1) * 9.0


def _sketch(pdf, origin, best, top):
    """A simple drawn route if the map image could not be produced at all."""
    center = (best or {}).get("center") or {}
    pdf.set_fill_color(*PINK)
    pdf.set_draw_color(*LINE)
    pdf.rect(MARGIN, top, CONTENT_W, 70, style="DF")
    pdf.set_draw_color(*CORAL)
    pdf.set_line_width(1.6)
    pdf.line(MARGIN + 18, top + 52, MARGIN + CONTENT_W - 24, top + 18)
    pdf.set_fill_color(*GREEN)
    pdf.ellipse(MARGIN + 13, top + 47, 9, 9, style="F")
    pdf.set_fill_color(*MAROON)
    pdf.ellipse(MARGIN + CONTENT_W - 29, top + 13, 10, 10, style="F")
    _text_at(pdf, top + 58, 4.5, 8.5, f"Start: {_short(origin[2], 60)}", SLATE, x=MARGIN + 26, width=120)
    _text_at(pdf, top + 10, 4.5, 8.5,
             f"Center: {_short(center.get('name') or 'see Alerts page', 60)}", SLATE,
             x=MARGIN + 26, width=120)
    _text_at(pdf, top + 74, 4, 8.2,
             "The map could not be drawn this time. Use the hazard map page for the live route.", SLATE)
    return top + 81


# ----------------------------------------------------------------------
# Page 1
# ----------------------------------------------------------------------
def _center_card(pdf, best):
    """The pink recommended-center card with the three stat columns."""
    top, height = 62.80, 36.0
    pdf.set_fill_color(*PINK)
    pdf.set_draw_color(*LINE)
    pdf.set_line_width(0.3)
    pdf.rect(MARGIN, top, CONTENT_W, height, style="DF")

    if not best:
        _text_at(pdf, 67.55, 4, 8.2, "NO OPEN CENTER RECOMMENDED", CORAL, "B", x=MARGIN + 6)
        _text_at(pdf, 75.0, 5.5, 11,
                 "Check the Alerts page or call 911. Go to the nearest open center once it is safe to travel.",
                 NAVY, x=MARGIN + 6, width=CONTENT_W - 12)
        pdf.set_y(top + height)
        return

    center = best.get("center") or {}
    _text_at(pdf, 67.55, 4, 8.2, "RECOMMENDED EVACUATION CENTER", CORAL, "B", x=MARGIN + 6)
    _text_at(pdf, 71.01, 7.5, 14, _short(center.get("name") or "Evacuation center", 58), NAVY, "B", x=MARGIN + 6)
    try:
        walk = f"{float(best.get('duration_min') or 0):.0f} min"
        distance = f"{float(best.get('distance_km') or 0):.1f} km"
    except (TypeError, ValueError):
        walk, distance = "-", "-"
    spaces = center.get("spaces")
    stats = (("WALK", walk), ("DISTANCE", distance),
             ("SPACES LEFT", "-" if spaces is None else str(spaces)))
    for i, (label, value) in enumerate(stats):
        x = MARGIN + 6 + i * 48.0
        _text_at(pdf, 83.54, 4, 7.6, label, SLATE, x=x)
        _text_at(pdf, 87.28, 7, 12, value, NAVY, "B", x=x)
    pdf.set_y(top + height)


def _page_one(pdf, user, origin, best, map_image, generated):
    _band(pdf, "LILIKAS NA GA?", "Household evacuation plan",
          f"Batangas City  |  generated {generated:%d %b %Y, %H:%M} PHT", 38.0, 2.2)

    who = f"Prepared for {_short((user or {}).get('name'), 60)}" if user and user.get("name") \
        else "Prepared for this household"
    _text_at(pdf, 47.48, 7, 13, who, NAVY, "B")

    parts = [f"Starting point: {float(origin[0]):.4f}, {float(origin[1]):.4f}"]
    if user and user.get("contact"):
        parts.append(f"Contact on file: {_short(user['contact'], 60)}")
    _text_at(pdf, 53.87, 5, 9.2, "   |   ".join(parts), SLATE)

    _center_card(pdf, best)

    _heading(pdf, "Route on the map", _cell_y(103.54, 6, 12))
    if map_image:
        pdf.image(io.BytesIO(map_image), x=MARGIN, y=MAP_Y, w=CONTENT_W)
        caption_y0 = MAP_Y + MAP_H + 0.94
        _text_at(pdf, caption_y0, 3.7, 7.6,
                 "Streets from OpenStreetMap; shading shows mapped flood and landslide areas.",
                 SLATE, "I")
        pointer_y0 = caption_y0 + 5.70
    else:
        pointer_y0 = _sketch(pdf, origin, best, MAP_Y)
    _text_at(pdf, pointer_y0, 5, 8.6,
             "Your checklist, emergency numbers and notes are on page 2.", SLATE, "B")


# ----------------------------------------------------------------------
# Page 2
# ----------------------------------------------------------------------
def _page_two(pdf, user, origin, best, checklist_ids, generated):
    _band(pdf, None, "Household evacuation plan - continued", None, 17.0, 1.6)

    center = (best or {}).get("center") or {}
    if best:
        try:
            walk = f"{float(best.get('duration_min') or 0):.0f} min walk"
        except (TypeError, ValueError):
            walk = "walking route"
        facilities = ", ".join(str(f) for f in (center.get("facilities") or [])[:4])
        parts = [str(center.get("name") or "Evacuation center"), walk]
        if facilities:
            parts.append(facilities)
        line = "  |  ".join(parts)
    else:
        line = "No open evacuation center could be recommended right now. Check the Alerts page."
    _text_at(pdf, 22.82, 5, 9.0, line, SLATE)

    _heading(pdf, "Your household checklist", _cell_y(36.72, 6, 12))
    done = set(checklist_ids or ())
    first_row = _cell_y(43.11, 4.9, 9.2)
    for i, (key, title, detail) in enumerate(CHECKLIST):
        x = MARGIN + (i % 2) * 89.0
        _check_item(pdf, x, first_row + (i // 2) * 12.40, 85.0, key in done, title, detail)

    _heading(pdf, "Why this center", _cell_y(82.44, 6, 12))
    reasons = [r for r in (best or {}).get("reasons") or [] if not _WALK_REASON.match(str(r))][:4]
    if not reasons:
        reasons = ["No route could be planned from this location right now."]
    end = _bullets(pdf, reasons, _cell_y(89.08, 5, 9.4))

    # Sections below flow, but keep the reference's spacing when the content fits.
    cell_y = _heading(pdf, "Emergency numbers", max(_cell_y(108.12, 6, 12), end + 3.45))
    row = cell_y + 6.52
    row = _kv(pdf, "National hotline", "911", row)
    row = _kv(pdf, "Batangas CDRRMO", "check the city's official page for the current number",
              row, value_color=SLATE)

    disc_y = max(_cell_y(127.95, 4.4, 7.9), row + 2.97)
    _text_at(pdf, disc_y, 4.4, 7.9,
             "This plan is a planning aid. Times are estimates and roads can be flooded or closed. "
             "Follow local officials first - their instructions override this plan.", SLATE, "I")

    if_y = _heading(pdf, "If you cannot reach that center",
                    max(_cell_y(138.43, 6, 12), disc_y + 8.8 + 2.00))
    end = _bullets(pdf, [
        "Check the Alerts page for another open center with space, or ask a barangay official.",
        "Call 911 if you are in immediate danger.",
        "Tell someone in your household where you went and when you left.",
    ], if_y + 6.47)

    notes_y = _heading(pdf, "Notes", max(_cell_y(164.14, 6, 12), end + 3.44))
    _notes(pdf, notes_y)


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

    pdf = PlanPDF(generated)
    pdf.add_page()
    _page_one(pdf, user, origin, best, map_image, generated)
    pdf.add_page()
    _page_two(pdf, user, origin, best, checklist_ids, generated)
    return bytes(pdf.output())

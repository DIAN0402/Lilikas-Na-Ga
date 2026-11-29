"""Build the one-page household evacuation plan PDF.

The page is meant to be printed and used on the way out: the recommended
evacuation center, the route map (the same street/hazard picture as the
hazard map page), a short "before you leave" checklist, and emergency
numbers.

Text is sanitised to Latin-1 because the built-in Helvetica font only
supports that range. The page says the document is a planning aid, not an
official evacuation order.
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
AMBER_BG = (255, 247, 230)
WHITE = (255, 255, 255)

PAGE_W, MARGIN = 210.0, 16.0
CONTENT_W = PAGE_W - 2 * MARGIN
MAP_H = CONTENT_W * 1000 / 1400      # the static map is rendered 1400x1000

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


def _fit(pdf, value, width):
    """Shorten text to the current font and width, adding an ellipsis."""
    text = clean(value)
    if pdf.get_string_width(text) <= width:
        return text
    while text and pdf.get_string_width(text + "...") > width:
        text = text[:-1]
    return text.rstrip() + "..."


class PlanPDF(FPDF):
    def __init__(self, generated=None):
        super().__init__(orientation="P", unit="mm", format="A4")
        self.generated = generated or datetime.now(PHT)
        self.set_margins(MARGIN, 14, MARGIN)
        self.set_auto_page_break(auto=False)
        self.set_title("Household evacuation plan - Lilikas na ga?")
        self.set_author("Lilikas na ga?")
        self.set_subject("Evacuation center, route map and emergency numbers")
        self.set_creator("Lilikas na ga? backend")

    def footer(self):
        self.set_y(-11)
        self.set_draw_color(*LINE)
        self.set_line_width(0.3)
        self.line(MARGIN, self.get_y(), PAGE_W - MARGIN, self.get_y())
        self.set_y(-8)
        self.set_font("Helvetica", "", 7)
        self.set_text_color(*SLATE)
        self.set_x(MARGIN)
        self.cell(CONTENT_W * 0.68, 4, text=clean("Planning aid only - always follow official instructions."))
        self.set_x(MARGIN + CONTENT_W * 0.68)
        self.cell(CONTENT_W * 0.32, 4, text=clean(f"Generated {self.generated:%d %b %Y, %H:%M} PHT"), align="R")


# ----------------------------------------------------------------------
# Drawing helpers
# ----------------------------------------------------------------------
def _band(pdf, title, subtitle):
    pdf.set_fill_color(*MAROON)
    pdf.rect(0, 0, PAGE_W, 19, style="F")
    pdf.set_fill_color(*CORAL)
    pdf.rect(0, 19, PAGE_W, 1.4, style="F")
    pdf.set_xy(MARGIN, 4.5)
    pdf.set_font("Helvetica", "B", 16)
    pdf.set_text_color(*WHITE)
    pdf.cell(0, 7, text=clean(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_xy(MARGIN, 12)
    pdf.set_font("Helvetica", "", 8.5)
    pdf.set_text_color(255, 236, 236)
    pdf.cell(0, 4, text=clean(subtitle))


def _section(pdf, title, gap=3.5):
    pdf.set_y(pdf.get_y() + gap)
    pdf.set_font("Helvetica", "B", 10.5)
    pdf.set_text_color(*MAROON)
    pdf.cell(0, 5, text=clean(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    y = pdf.get_y()
    pdf.set_draw_color(*LINE)
    pdf.set_line_width(0.3)
    pdf.line(MARGIN, y, PAGE_W - MARGIN, y)
    pdf.set_y(y + 2)


def _para(pdf, text, size=8.8, color=SLATE, h=4.4, style=""):
    pdf.set_x(MARGIN)
    pdf.set_font("Helvetica", style, size)
    pdf.set_text_color(*color)
    pdf.multi_cell(CONTENT_W, h, text=clean(text), new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _bullets(pdf, items, size=9.1):
    for item in items:
        pdf.set_x(MARGIN)
        pdf.set_font("Helvetica", "B", size)
        pdf.set_text_color(*CORAL)
        pdf.cell(4, 4.7, text="-")
        pdf.set_x(MARGIN + 4)
        pdf.set_font("Helvetica", "", size)
        pdf.set_text_color(*NAVY)
        pdf.multi_cell(CONTENT_W - 4, 4.7, text=clean(item),
                       new_x=XPos.LMARGIN, new_y=YPos.NEXT)


def _center_card(pdf, best):
    """The destination, in one compact block at the top of the page."""
    y = pdf.get_y()
    height = 24
    pdf.set_fill_color(*PINK)
    pdf.rect(MARGIN, y, CONTENT_W, height, style="F")
    pdf.set_fill_color(*MAROON)
    pdf.rect(MARGIN, y, 2.2, height, style="F")

    if not best:
        pdf.set_xy(MARGIN + 6, y + 4)
        pdf.set_font("Helvetica", "B", 7.5)
        pdf.set_text_color(*CORAL)
        pdf.cell(0, 4, text=clean("NO OPEN CENTER RECOMMENDED"))
        pdf.set_xy(MARGIN + 6, y + 9)
        pdf.set_font("Helvetica", "B", 12.5)
        pdf.set_text_color(*MAROON)
        pdf.cell(0, 6, text=clean("Check the Alerts page or call 911"))
        pdf.set_xy(MARGIN + 6, y + 16.5)
        pdf.set_font("Helvetica", "", 8.6)
        pdf.set_text_color(*SLATE)
        pdf.cell(0, 4.5, text=clean("Go to the nearest open center once it is safe to travel."))
        pdf.set_y(y + height + 2)
        return

    center = best.get("center") or {}
    status = str(center.get("status") or "open").capitalize()
    spaces = center.get("spaces")
    try:
        walk = (f"{float(best.get('duration_min') or 0):.0f} min walk "
                f"({float(best.get('distance_km') or 0):.1f} km)")
    except (TypeError, ValueError):
        walk = "Walking route"

    pdf.set_xy(MARGIN + 6, y + 3.5)
    pdf.set_font("Helvetica", "B", 7.5)
    pdf.set_text_color(*CORAL)
    pdf.cell(0, 4, text=clean("GO TO"))

    pdf.set_xy(MARGIN + 6, y + 7.5)
    pdf.set_font("Helvetica", "B", 13.5)
    pdf.set_text_color(*MAROON)
    pdf.cell(0, 6.5, text=_fit(pdf, center.get("name") or "Evacuation center", CONTENT_W - 12))

    pdf.set_xy(MARGIN + 6, y + 16)
    pdf.set_font("Helvetica", "", 8.8)
    pdf.set_text_color(*NAVY)
    detail = status + (f" - {spaces} spaces left" if spaces is not None else "") + f" - {walk}"
    pdf.cell(0, 4.5, text=_fit(pdf, detail, CONTENT_W - 12))
    pdf.set_y(y + height + 2)


def _caution(pdf, best):
    """One short warning when the route crosses mapped high-hazard ground."""
    exposure = (best or {}).get("route_exposure") or {}
    kinds = []
    try:
        if float(exposure.get("flood") or 0) >= 0.05:
            kinds.append("flood-prone")
        if float(exposure.get("landslide") or 0) >= 0.05:
            kinds.append("landslide-prone")
    except (TypeError, ValueError):
        pass
    if not kinds:
        return

    y = pdf.get_y()
    pdf.set_fill_color(*AMBER_BG)
    pdf.rect(MARGIN, y, CONTENT_W, 7.2, style="F")
    pdf.set_xy(MARGIN + 3, y + 1.6)
    pdf.set_font("Helvetica", "B", 8.2)
    pdf.set_text_color(*AMBER)
    text = "Caution: part of this route crosses mapped " + " and ".join(kinds) + " ground."
    pdf.cell(0, 4, text=_fit(pdf, text, CONTENT_W - 6))
    pdf.set_y(y + 9)


def _sketch(pdf, origin, best):
    """A simple drawn route if the map image could not be produced at all."""
    center = (best or {}).get("center") or {}
    y = pdf.get_y()
    pdf.set_fill_color(*PINK)
    pdf.set_draw_color(*LINE)
    pdf.rect(MARGIN, y, CONTENT_W, 58, style="DF")
    pdf.set_draw_color(*CORAL)
    pdf.set_line_width(1.6)
    pdf.line(MARGIN + 18, y + 42, MARGIN + CONTENT_W - 24, y + 16)
    pdf.set_fill_color(*GREEN)
    pdf.ellipse(MARGIN + 13, y + 37, 9, 9, style="F")
    pdf.set_fill_color(*MAROON)
    pdf.ellipse(MARGIN + CONTENT_W - 29, y + 11, 10, 10, style="F")
    pdf.set_font("Helvetica", "", 8.2)
    pdf.set_text_color(*SLATE)
    pdf.text(MARGIN + 26, y + 48, clean(f"Start: {_short(origin[2], 60)}"))
    pdf.text(MARGIN + 26, y + 10, clean(f"Center: {_short(center.get('name') or 'see Alerts page', 60)}"))
    pdf.set_y(y + 62)
    _para(pdf, "The map could not be drawn this time. Use the hazard map page for the live route.",
          size=8, h=4)


def _legend(pdf):
    """The legend row under the map, matching app.css .legend on the map page."""
    y = pdf.get_y() + 1.6
    items = [
        ("square", (79, 143, 208), "Flood: darker = higher"),
        ("square", (215, 155, 59), "Landslide"),
        ("circle", (211, 47, 47), "Your location"),
        ("line", (211, 47, 47), "Route"),
        ("circle", (35, 118, 96), "Open center (ring = recommended)"),
    ]
    pdf.set_font("Helvetica", "", 7.4)
    pdf.set_text_color(*SLATE)
    x = MARGIN
    for kind, color, text in items:
        if kind == "square":
            pdf.set_fill_color(*color)
            pdf.rect(x, y + 0.35, 2.7, 2.7, style="F")
        elif kind == "circle":
            pdf.set_fill_color(*color)
            pdf.ellipse(x, y + 0.35, 2.7, 2.7, style="F")
        else:
            pdf.set_draw_color(*color)
            pdf.set_line_width(1.1)
            pdf.line(x, y + 1.7, x + 2.7, y + 1.7)
        width = pdf.get_string_width(text)
        pdf.set_xy(x + 3.6, y - 0.55)
        pdf.cell(width + 0.5, 3.6, text=clean(text))
        x += 3.6 + width + 4.2
    pdf.set_y(y + 4.8)


def _map(pdf, map_image, origin, best):
    _section(pdf, "Route map")
    y = pdf.get_y()
    if map_image:
        pdf.image(io.BytesIO(map_image), x=MARGIN, y=y, w=CONTENT_W)
        pdf.set_y(y + MAP_H + 1.5)
        _legend(pdf)
        _para(pdf, "Streets © OpenStreetMap contributors. Flood and landslide shading is planning data, "
                   "not a live warning - check the live map before leaving.", size=7.6, h=3.8)
    else:
        _sketch(pdf, origin, best)


def _before_you_leave(pdf):
    _section(pdf, "Before you leave", gap=3.5)
    _bullets(pdf, [
        "Check that this center is still open. Conditions can change quickly.",
        "Follow official instructions. Responders may direct you to a different center.",
        "Never walk or drive through floodwater. Turn back and move to higher ground.",
        "Bring water, medicine, documents, phone, power bank and flashlight if you can.",
    ])


def _contacts(pdf):
    _section(pdf, "Emergency numbers", gap=3.5)
    rows = [
        ("National emergency hotline", "911", True),
        ("City disaster office (CDRRMO)", "", False),
        ("Barangay assistance desk", "", False),
        ("Household meeting point", "", False),
    ]
    for label, value, hot in rows:
        y = pdf.get_y()
        pdf.set_font("Helvetica", "B" if hot else "", 9)
        pdf.set_text_color(*NAVY)
        pdf.set_xy(MARGIN, y)
        pdf.cell(92, 5.4, text=clean(label))
        if hot:
            pdf.set_font("Helvetica", "B", 11.5)
            pdf.set_text_color(*CORAL)
            pdf.set_xy(MARGIN + 92, y - 0.7)
            pdf.cell(30, 6, text=value)
        else:
            pdf.set_draw_color(170, 180, 190)
            pdf.set_line_width(0.3)
            pdf.line(MARGIN + 92, y + 4.6, PAGE_W - MARGIN, y + 4.6)
        pdf.set_y(y + 5.6)

    pdf.set_y(pdf.get_y() + 2)
    _para(pdf, "If this center is full or the route is blocked, choose another open center on the hazard map, "
               "or call 911 or your barangay assistance desk.", size=8, h=4)


# ----------------------------------------------------------------------
# Entry point
# ----------------------------------------------------------------------
def build(user=None, origin=None, plan=None, map_image=None, generated=None):
    """The one-page PDF as bytes.

    user            the signed-in account ({name, contact}) or None
    origin          (lat, lon, label) of the starting point
    plan            the dict returned by routing.plan(...)
    map_image       JPEG/PNG bytes from plan_map.render(), or None for a drawn sketch
    generated       timezone-aware datetime (defaults to now in Philippine Time)
    """
    origin = origin or (13.7565, 121.0583, "Batangas City")
    routes = (plan or {}).get("routes") or []
    best = next((r for r in routes if r.get("recommended")), routes[0] if routes else None)
    generated = generated or datetime.now(PHT)

    pdf = PlanPDF(generated)
    pdf.add_page()
    _band(pdf, "Household evacuation plan", "Lilikas na ga?  -  Batangas City")

    pdf.set_y(23)
    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(*SLATE)
    who = f"Prepared for {_short((user or {}).get('name'), 45)}" if user and user.get("name") else "Prepared for this household"
    pdf.cell(0, 4.5, text=clean(who), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font("Helvetica", "", 8.5)
    pdf.cell(0, 4.2, text=clean(f"{_short(origin[2], 70)}  -  {generated:%d %b %Y, %H:%M} PHT"),
             new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    pdf.set_y(pdf.get_y() + 2)
    _center_card(pdf, best)
    _caution(pdf, best)
    _map(pdf, map_image, origin, best)
    _before_you_leave(pdf)
    _contacts(pdf)
    return bytes(pdf.output())

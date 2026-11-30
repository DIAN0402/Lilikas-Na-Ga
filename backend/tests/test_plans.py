import re

from conftest import POBLACION


def _pages(data):
    """Count page objects without counting the /Pages tree node."""
    return len(re.findall(rb"/Type\s*/Page(?!s)", data))


def test_plan_pdf_download(client):
    """The Preparedness page always gets the two-page plan with the route map."""
    r = client.get(f"/api/plan.pdf?lat={POBLACION[0]}&lon={POBLACION[1]}&label=Poblacion")
    assert r.status_code == 200
    assert r.mimetype == "application/pdf"
    assert r.data.startswith(b"%PDF-")
    assert len(r.data) > 5000
    assert _pages(r.data) == 2
    assert b"/Subtype /Image" in r.data
    assert r.headers["Content-Disposition"].startswith("attachment")
    assert "lilikas-evacuation-plan" in r.headers["Content-Disposition"]


def test_plan_pdf_uses_default_location(client):
    r = client.get("/api/plan.pdf")
    assert r.status_code == 200 and r.data.startswith(b"%PDF-")
    assert _pages(r.data) == 2


def test_plan_pdf_accepts_the_local_checklist(client):
    """A guest can pass the checklist ticks kept in this browser."""
    r = client.get(f"/api/plan.pdf?lat={POBLACION[0]}&lon={POBLACION[1]}"
                   "&checklist=water_food,medicine,not-a-real-id")
    assert r.status_code == 200 and r.data.startswith(b"%PDF-")
    assert _pages(r.data) == 2

from conftest import POBLACION


def test_plan_pdf_download(client, monkeypatch):
    """The Preparedness page must always get a PDF, even without map tiles."""
    monkeypatch.setenv("MAP_TILES", "off")
    r = client.get(f"/api/plan.pdf?lat={POBLACION[0]}&lon={POBLACION[1]}&label=Poblacion")
    assert r.status_code == 200
    assert r.mimetype == "application/pdf"
    assert r.data.startswith(b"%PDF-")
    assert len(r.data) > 5000
    assert r.data.count(b"/Type /Page") >= 2
    assert r.headers["Content-Disposition"].startswith("attachment")
    assert "lilikas-evacuation-plan" in r.headers["Content-Disposition"]


def test_plan_pdf_uses_default_location(client, monkeypatch):
    monkeypatch.setenv("MAP_TILES", "off")
    r = client.get("/api/plan.pdf")
    assert r.status_code == 200 and r.data.startswith(b"%PDF-")

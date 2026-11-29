"""The PDF map's tile cache: downloaded once, then served from disk."""

import io

from PIL import Image

import plan_map


def _png(colour=(120, 160, 200)):
    buf = io.BytesIO()
    Image.new("RGB", (256, 256), colour).save(buf, "PNG")
    return buf.getvalue()


class _Resp:
    def __init__(self, data):
        self._data = data

    def read(self, size=-1):
        return self._data if size < 0 else self._data[:size]

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def test_tile_is_downloaded_once_then_read_from_disk(monkeypatch, tmp_path):
    monkeypatch.setattr(plan_map, "TILE_DIR", tmp_path)
    monkeypatch.setattr(plan_map, "USE_TILES", True)
    calls = []

    def fake_urlopen(req, timeout=None):
        calls.append(req.full_url)
        return _Resp(_png())

    monkeypatch.setattr(plan_map.urllib.request, "urlopen", fake_urlopen)

    first = plan_map._fetch_tile(16, 55590, 34458)
    second = plan_map._fetch_tile(16, 55590, 34458)

    assert first is not None and first[3].startswith(b"\x89PNG")
    assert second is not None and second[3] == first[3]
    assert len(calls) == 1, "the second render must come from the disk cache"
    assert (tmp_path / "16" / "55590" / "34458.png").is_file()


def test_tiles_can_be_switched_off(monkeypatch, tmp_path):
    monkeypatch.setattr(plan_map, "TILE_DIR", tmp_path)
    monkeypatch.setattr(plan_map, "USE_TILES", False)
    assert plan_map._fetch_tile(16, 1, 1) is None
    assert plan_map._streets(16, 0.0, 0.0, 512, 512) is None


def test_map_renders_without_the_network(monkeypatch):
    """With no tiles the picture still comes out as a JPEG."""
    monkeypatch.setattr(plan_map, "USE_TILES", False)
    data = plan_map.render((13.7565, 121.0583, "Poblacion"), None)
    assert data is not None and data.startswith(b"\xff\xd8")

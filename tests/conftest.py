import json
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dashboard.config import settings

REAL_DATA = Path(__file__).resolve().parents[1] / "data"

SHEET = (
    "Timestamp,Email,Name,I'd like to help with,Why should you be chosen?,Selected\n"
    "1/2/2027 10:00:00,ana@example.com,Ana,Program: talks,I organised PyCon,yes\n"
    "1/3/2027 11:00:00,bo@example.com,Bo,Communications: social,,\n"
)


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    """A throwaway copy of data/ with a small fake sheet, so tests never touch the real files."""
    d = tmp_path / "data"
    d.mkdir()
    shutil.copy(REAL_DATA / "teams.json", d / "teams.json")
    (d / "sheet.csv").write_text(SHEET, encoding="utf-8")
    (d / "emails.json").write_text(json.dumps({"threads": []}), encoding="utf-8")
    monkeypatch.setattr(settings, "data_dir", d)
    return d


@pytest.fixture
def client(data_dir):
    from dashboard.app import app

    return TestClient(app)

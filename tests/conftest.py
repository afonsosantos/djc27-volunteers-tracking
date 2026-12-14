import json
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dashboard.config import settings

FIXTURES = Path(__file__).resolve().parent / "fixtures"
EVENT = "conf-2027"
OTHER = "other-2027"

SHEET = (
    "Timestamp,Email,Name,I'd like to help with,Why should you be chosen?,Selected\n"
    "1/2/2027 10:00:00,ana@example.com,Ana,Program: talks,I organised PyCon,yes\n"
    "1/3/2027 11:00:00,bo@example.com,Bo,Communications: social,,\n"
)


@pytest.fixture
def data_root(tmp_path, monkeypatch):
    """A throwaway DATA_DIR with two fake events, so tests never touch real data."""
    root = tmp_path / "data"
    for event, name in ((EVENT, "Conf 2027"), (OTHER, "Other 2027")):
        d = root / event
        d.mkdir(parents=True)
        shutil.copy(FIXTURES / "teams.json", d / "teams.json")
        (d / "event.json").write_text(json.dumps({"name": name}), encoding="utf-8")
        (d / "emails.json").write_text(json.dumps({"threads": []}), encoding="utf-8")
    (root / EVENT / "sheet.csv").write_text(SHEET, encoding="utf-8")
    (root / "not-an-event").mkdir()  # no teams.json: ignored
    monkeypatch.setattr(settings, "data_dir", root)
    return root


@pytest.fixture
def data_dir(data_root):
    """The folder of the event most tests use."""
    return data_root / EVENT


@pytest.fixture
def client(data_root):
    from dashboard.app import app

    return TestClient(app)

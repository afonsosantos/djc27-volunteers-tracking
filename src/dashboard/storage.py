"""Reading and writing the files in data/. Writes are atomic (temp file, then rename),
so a crash mid-save never leaves a half-written file."""

import csv
import io
import json
import os
from pathlib import Path
from typing import Any

from dashboard.config import settings

BOM = chr(0xFEFF)  # Google's CSV export may start with a byte-order mark


def path(name: str) -> Path:
    return settings.data_dir / name


def read_json(name: str, default: Any = None) -> Any:
    p = path(name)
    if not p.exists():
        return default
    return json.loads(p.read_text(encoding="utf-8"))


def write_text(name: str, text: str) -> None:
    p = path(name)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, p)


def write_json(name: str, data: Any) -> None:
    write_text(name, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def read_text(name: str) -> str:
    p = path(name)
    return p.read_text(encoding="utf-8") if p.exists() else ""


def is_form_export(text: str) -> bool:
    """The volunteer form export always starts with a Timestamp column."""
    return text.lstrip(BOM).startswith("Timestamp")


def parse_sheet(text: str) -> list[dict[str, str]]:
    """Form responses as a list of {column: value}, blank rows dropped."""
    reader = csv.DictReader(io.StringIO(text.lstrip(BOM)))
    rows = []
    for row in reader:
        clean = {(k or "").strip(): (v or "").strip() for k, v in row.items() if k}
        if any(clean.values()):
            rows.append(clean)
    return rows

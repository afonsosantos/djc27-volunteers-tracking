"""Reading and writing the data directory. Each event has its own folder, DATA_DIR/<event>/, holding the
same set of files. Writes are atomic (temp file, then rename), so a crash mid-save never leaves a
half-written file."""

import csv
import io
import json
import os
import re
from pathlib import Path
from typing import Any

from dashboard.config import settings

BOM = chr(0xFEFF)  # Google's CSV export may start with a byte-order mark
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,62}$")


class NoSuchEvent(Exception):
    pass


def event_dir(event: str) -> Path:
    """The folder of an event. Only plain slugs are accepted, so a name can never point outside DATA_DIR."""
    if not SLUG.match(event):
        raise NoSuchEvent(event)
    d = settings.data_dir / event
    if not (d / "teams.json").is_file():
        raise NoSuchEvent(event)
    return d


def events() -> list[dict[str, str]]:
    """Every folder in DATA_DIR that has a teams.json, with the name from its event.json."""
    out = []
    if settings.data_dir.is_dir():
        for d in sorted(settings.data_dir.iterdir()):
            if d.is_dir() and SLUG.match(d.name) and (d / "teams.json").is_file():
                try:
                    name = read_json(d.name, "event.json", {}).get("name")
                except ValueError:  # a broken event.json shouldn't hide the other events
                    name = None
                out.append({"id": d.name, "name": name or d.name})
    return out


def path(event: str, name: str) -> Path:
    return event_dir(event) / name


def read_json(event: str, name: str, default: Any = None) -> Any:
    p = path(event, name)
    if not p.exists():
        return default
    return json.loads(p.read_text(encoding="utf-8"))


def write_text(event: str, name: str, text: str) -> None:
    p = path(event, name)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, p)


def write_json(event: str, name: str, data: Any) -> None:
    write_text(event, name, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def read_text(event: str, name: str) -> str:
    p = path(event, name)
    return p.read_text(encoding="utf-8") if p.exists() else ""


# What Google Forms calls its first column, by the sheet's language. Rows come out with "Timestamp".
TIMESTAMP_NAMES = ("Timestamp", "Carimbo de data/hora", "Marca temporal", "Marca de tiempo", "Horodateur", "Zeitstempel")


def is_form_export(text: str) -> bool:
    """A Google Form's responses always start with its timestamp column."""
    return text.lstrip(BOM).startswith(TIMESTAMP_NAMES)


def parse_sheet(text: str) -> list[dict[str, str]]:
    """Form responses as a list of {column: value}, blank rows dropped."""
    reader = csv.DictReader(io.StringIO(text.lstrip(BOM)))
    rows = []
    for row in reader:
        clean = {(k or "").strip(): (v or "").strip() for k, v in row.items() if k}
        for name in TIMESTAMP_NAMES[1:]:
            if name in clean:
                clean["Timestamp"] = clean.pop(name)
        if any(clean.values()):
            rows.append(clean)
    return rows

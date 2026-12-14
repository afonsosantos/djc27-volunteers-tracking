"""Pull an event's form responses, and optionally its Program Team tab, from its private Google Sheet,
through the Apps Script web app in sheets-sync/. Each event has its own script, whose URL and key are in
DATA_DIR/<event>/sync.env (never served to the page)."""

import csv
import io
import urllib.error
import urllib.parse
import urllib.request

from dashboard import storage
from dashboard.config import load_env

FORM_TAB = "Form Responses 1"
PROGRAM_TAB = "Program Team"


class SyncError(Exception):
    """A problem the person can fix; the message is shown in the dashboard."""


def fetch_tab(url: str, key: str, sheet: str) -> str:
    query = urllib.parse.urlencode({"key": key, "sheet": sheet})
    req = urllib.request.Request(f"{url}?{query}", headers={"User-Agent": "volunteer-seats-dashboard"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            text = resp.read().decode("utf-8")
    except urllib.error.URLError as exc:
        raise SyncError(f"Couldn't reach the Apps Script ({exc}).") from exc
    if text.strip() == "forbidden":
        raise SyncError(
            "The Apps Script refused the key. Make sure Code.gs and sync.env have the same "
            "SHEETS_SYNC_KEY and that you deployed a new version."
        )
    if text.startswith("no such sheet"):
        raise SyncError(f"The sheet has no tab called '{sheet}'.")
    if text.lstrip().startswith("<"):
        raise SyncError("Google returned a web page instead of CSV. Check the web app is deployed with access 'Anyone'.")
    return text


def _selected_by_email(rows: list[dict[str, str]]) -> dict[str, str]:
    return {r.get("Email", "").lower(): r.get("Selected", "") for r in rows}


def program_tab_emails(text: str) -> list[str]:
    """The Program Team tab lists one person per row, with the email in column B."""
    emails = []
    for row in csv.reader(io.StringIO(text)):
        cell = (row[1] if len(row) > 1 else "").strip().lower()
        if "@" in cell:
            emails.append(cell)
    return emails


def sync_from_sheets(event: str) -> dict:
    env = load_env(storage.path(event, "sync.env"))
    url, key = env.get("SHEETS_SYNC_URL"), env.get("SHEETS_SYNC_KEY")
    if not url or not key:
        raise SyncError(
            f"Not set up yet for this event: deploy sheets-sync/Code.gs on its sheet and put the web app URL "
            f"and key in SHEETS_SYNC_URL and SHEETS_SYNC_KEY in {event}/sync.env in the data folder "
            "(see sheets-sync/README.md)."
        )
    form_tab = env.get("FORM_TAB") or FORM_TAB
    program_tab = env.get("PROGRAM_TAB", PROGRAM_TAB)  # set it empty for a sheet without that tab

    form = fetch_tab(url, key, form_tab)
    if not storage.is_form_export(form):
        raise SyncError(f"The tab '{form_tab}' doesn't start with the form's Timestamp column; refusing to overwrite sheet.csv.")

    old_rows = storage.parse_sheet(storage.read_text(event, "sheet.csv"))
    new_rows = storage.parse_sheet(form)
    old_sel, new_sel = _selected_by_email(old_rows), _selected_by_email(new_rows)
    changes = [
        {"email": email, "from": old_sel.get(email, ""), "to": sel}
        for email, sel in new_sel.items()
        if email and old_sel.get(email, "") != sel
    ]
    storage.write_text(event, "sheet.csv", form)

    program = []
    if program_tab:
        try:
            program = program_tab_emails(fetch_tab(url, key, program_tab))
        except SyncError:
            program = []
    if program:
        teams = storage.read_json(event, "teams.json")
        teams["programTeamTab"] = program
        storage.write_json(event, "teams.json", teams)

    return {
        "rows": len(new_rows),
        "newRows": max(0, len(new_rows) - len(old_rows)),
        "selectedChanges": changes,
        "programTeam": len(program) or None,
    }

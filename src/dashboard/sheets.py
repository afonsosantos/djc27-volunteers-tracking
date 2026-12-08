"""Pull the form responses and the Program Team tab from the private Google Sheet, through the
Apps Script web app in sheets-sync/ (its URL and key are in .env)."""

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
    req = urllib.request.Request(f"{url}?{query}", headers={"User-Agent": "djc27-dashboard"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            text = resp.read().decode("utf-8")
    except urllib.error.URLError as exc:
        raise SyncError(f"Couldn't reach the Apps Script ({exc}).") from exc
    if text.strip() == "forbidden":
        raise SyncError(
            "The Apps Script refused the key. Make sure Code.gs and .env have the same "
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


def sync_from_sheets() -> dict:
    env = load_env()
    url, key = env.get("SHEETS_SYNC_URL"), env.get("SHEETS_SYNC_KEY")
    if not url or not key:
        raise SyncError(
            "Not set up yet: deploy sheets-sync/Code.gs and put its web app URL in SHEETS_SYNC_URL "
            "in .env (see sheets-sync/README.md)."
        )

    form = fetch_tab(url, key, FORM_TAB)
    if not storage.is_form_export(form):
        raise SyncError("The form tab doesn't start with a Timestamp column; refusing to overwrite data/sheet.csv.")

    old_rows = storage.parse_sheet(storage.read_text("sheet.csv"))
    new_rows = storage.parse_sheet(form)
    old_sel, new_sel = _selected_by_email(old_rows), _selected_by_email(new_rows)
    changes = [
        {"email": email, "from": old_sel.get(email, ""), "to": sel}
        for email, sel in new_sel.items()
        if email and old_sel.get(email, "") != sel
    ]
    storage.write_text("sheet.csv", form)

    try:
        program = program_tab_emails(fetch_tab(url, key, PROGRAM_TAB))
    except SyncError:
        program = []
    if program:
        teams = storage.read_json("teams.json")
        teams["programTeamTab"] = program
        storage.write_json("teams.json", teams)

    return {
        "rows": len(new_rows),
        "newRows": max(0, len(new_rows) - len(old_rows)),
        "selectedChanges": changes,
        "programTeam": len(program) or None,
    }

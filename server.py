#!/usr/bin/env python3
"""Local server for the DjangoCon Europe 2027 volunteer seats dashboard.

    uv run server.py             # http://localhost:8027

Serves the static files and keeps dashboard state in data/:
  overrides.json  seat changes made in the dashboard
  checkin.json    who has arrived, per conference day
  replies.json    reply emails queued for Claude to turn into Gmail drafts
"Update from Google Sheets" pulls the form responses and the Program Team
tab through the Apps Script in sheets-sync/ (configured in .env). A manual
CSV export can still be imported instead; it replaces data/sheet.csv.
"""
import csv
import io
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, "data")
PORT = int(os.environ.get("PORT", "8027"))
MAX_BODY = 2 * 1024 * 1024
# Files the dashboard may overwrite via PUT /api/<name>
JSON_STORES = {"overrides", "checkin", "replies"}


def load_env():
    """Read KEY=VALUE lines from .env next to this file (no extra dependency)."""
    env = {}
    path = os.path.join(ROOT, ".env")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    key, value = line.split("=", 1)
                    env[key.strip()] = value.strip()
    return env


class SyncError(Exception):
    pass


def fetch_tab(url, key, sheet):
    query = urllib.parse.urlencode({"key": key, "sheet": sheet})
    req = urllib.request.Request(f"{url}?{query}", headers={"User-Agent": "djc27-dashboard"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            text = resp.read().decode("utf-8")
    except urllib.error.URLError as exc:
        raise SyncError(f"Couldn't reach the Apps Script ({exc}).") from exc
    if text.strip() == "forbidden":
        raise SyncError("The Apps Script refused the key. Make sure Code.gs and .env have the same SHEETS_SYNC_KEY and that you deployed a new version.")
    if text.startswith("no such sheet"):
        raise SyncError(f"The sheet has no tab called '{sheet}'.")
    if text.lstrip().startswith("<"):
        raise SyncError("Google returned a web page instead of CSV. Check the web app is deployed with access 'Anyone'.")
    return text


def selected_by_email(csv_text):
    rows = list(csv.DictReader(io.StringIO(csv_text.lstrip("﻿"))))
    return {(r.get("Email") or "").strip().lower(): (r.get("Selected") or "").strip() for r in rows}, rows


def sync_from_sheets():
    env = load_env()
    url, key = env.get("SHEETS_SYNC_URL"), env.get("SHEETS_SYNC_KEY")
    if not url or not key:
        raise SyncError("Not set up yet: deploy sheets-sync/Code.gs and put its web app URL in SHEETS_SYNC_URL in .env (see sheets-sync/README.md).")

    form = fetch_tab(url, key, "Form Responses 1")
    if not form.lstrip("﻿").startswith("Timestamp"):
        raise SyncError("The form tab doesn't start with a Timestamp column; refusing to overwrite data/sheet.csv.")

    sheet_path = os.path.join(DATA, "sheet.csv")
    old = open(sheet_path, encoding="utf-8").read() if os.path.exists(sheet_path) else ""
    old_sel, old_rows = selected_by_email(old) if old else ({}, [])
    new_sel, new_rows = selected_by_email(form)
    changes = [
        {"email": email, "from": old_sel.get(email, ""), "to": sel}
        for email, sel in new_sel.items()
        if email and old_sel.get(email, "") != sel
    ]
    with open(sheet_path + ".tmp", "w", encoding="utf-8") as fh:
        fh.write(form)
    os.replace(sheet_path + ".tmp", sheet_path)

    # Program Team tab: one email per row in column B
    program = []
    try:
        tab = fetch_tab(url, key, "Program Team")
        for row in csv.reader(io.StringIO(tab)):
            cell = (row[1] if len(row) > 1 else "").strip().lower()
            if "@" in cell:
                program.append(cell)
    except SyncError:
        program = None
    if program:
        teams_path = os.path.join(DATA, "teams.json")
        with open(teams_path, encoding="utf-8") as fh:
            teams = json.load(fh)
        teams["programTeamTab"] = program
        with open(teams_path + ".tmp", "w", encoding="utf-8") as fh:
            json.dump(teams, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        os.replace(teams_path + ".tmp", teams_path)

    return {
        "rows": len(new_rows),
        "newRows": max(0, len(new_rows) - len(old_rows)),
        "selectedChanges": changes,
        "programTeam": len(program) if program else None,
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise ValueError("body too large")
        return self.rfile.read(length)

    def _reply(self, code, payload):
        data = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _write(self, name, data):
        path = os.path.join(DATA, name)
        tmp = path + ".tmp"
        with open(tmp, "wb") as fh:
            fh.write(data)
        os.replace(tmp, path)

    def do_POST(self):
        if self.path == "/api/sync-sheet":
            try:
                return self._reply(200, sync_from_sheets())
            except SyncError as exc:
                return self._reply(400, {"error": str(exc)})
        self._reply(404, {"error": "not found"})

    def do_PUT(self):
        try:
            name = self.path.removeprefix("/api/")
            if name in JSON_STORES:
                body = self._body()
                json.loads(body)  # validate
                self._write(name + ".json", body)
                return self._reply(200, {"ok": True})
            if self.path == "/api/sheet":
                body = self._body()
                if not body.decode("utf-8").lstrip("﻿").startswith("Timestamp"):
                    return self._reply(400, {"error": "That file doesn't look like the volunteer form export (first column should be Timestamp)."})
                self._write("sheet.csv", body)
                return self._reply(200, {"ok": True})
        except (ValueError, UnicodeDecodeError) as exc:
            return self._reply(400, {"error": str(exc)})
        self._reply(404, {"error": "not found"})


if __name__ == "__main__":
    print(f"Volunteer seats dashboard: http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()

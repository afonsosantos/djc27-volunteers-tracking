# DjangoCon Europe 2027 volunteer seats

A local dashboard for organising DjangoCon Europe 2027 volunteers into teams.

```sh
uv run dashboard            # http://localhost:8027
RELOAD=1 uv run dashboard   # restarts on code changes, for development
uv run pytest               # tests
```

## Views

- **Seats**: teams, their leads and members, with Gravatar photos (initials when someone has none). You can add people from the row at the bottom of each team (anyone can be in several teams, or lead several) and see who is still waiting for a seat. Showing a photo sends a hash of that person's email to gravatar.com, for seated people only.
- **Autopilot**: suggests seats for the applicants who are still waiting. It looks at who the organisers marked in the sheet's Selected column, then fills each team towards a target size. Nothing changes until you press Apply.
- **Share**: a compact image of every team, to copy or download for WhatsApp.
- **Replies**: welcome emails written from each person's seat. Queued emails are turned into Gmail drafts by Claude. This view also tracks who was emailed and who confirmed.
- **Group email**: one email to members and leads, members only, or leads only, in the teams you pick. It goes to 2027@djangocon.eu with everyone in BCC, and leaves out people who declined. **Not selected** writes the answer for applicants without a seat, and skips anyone who was already told. Queued emails are turned into Gmail drafts by Claude.

## Layout

```
src/dashboard/        FastAPI backend
  app.py              routes: GET /api/data, PUT /api/stores/{name}, PUT /api/sheet, POST /api/sync-sheet
  models.py           shapes of the files the page saves; a save that doesn't match is refused
  storage.py          reading and writing data/ (atomic writes)
  sheets.py           Google Sheets sync through the Apps Script
  config.py           paths and settings (PORT, DATA_DIR, RELOAD)
static/               the page, no build step
  index.html
  css/app.css         site palette and fonts (from 2027.djangocon.eu)
  js/main.js          loads data, tabs, header buttons
  js/state.js         people and seats built from the data; seat changes
  js/api.js, dom.js   server calls and DOM helpers
  js/views/*.js       one module per tab
data/                 the data (see below)
tests/                API tests, run on a temporary copy of data/
```

## Data

Everything lives in `data/` as JSON (and the form responses as CSV), so changes show up as readable git diffs and Claude can edit the files directly.

| File | What it holds | Who changes it |
|---|---|---|
| `sheet.csv` | Volunteer form responses | "Update from Google Sheets" or "Import CSV" |
| `teams.json` | Teams, website credits, Program Team tab, Autopilot targets | Edited by hand; the sync updates the Program Team tab |
| `overrides.json` | Seat changes made in the dashboard | The dashboard |
| `replies.json` | Emails written, queued, sent and confirmed | The dashboard and Claude |
| `group.json` | Group emails: the one being written, and those queued, drafted and sent | The dashboard and Claude |
| `emails.json` | Organiser email threads to answer | Claude |
| `event.json` | Email signature | Edited by hand |

This repo contains applicants' personal data, so keep it private. The server only listens on localhost.

## Google Sheets sync

See [`sheets-sync/README.md`](sheets-sync/README.md). The sync URL and key go in `.env`, which is gitignored together with the filled-in `sheets-sync/Code.gs`.

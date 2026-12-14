# Volunteer seats

A dashboard for organising conference volunteers into teams, for several events at once (DjangoCon Europe 2027, PyCon Portugal 2027, ...). It runs on the organiser's LAN server; the data is not in this repo.

```sh
uv run dashboard            # http://localhost:8027, reads ./data unless DATA_DIR is set
RELOAD=1 uv run dashboard   # restarts on code changes, for development
uv run pytest               # tests, on fake data in tests/fixtures
```

Settings come from environment variables: `HOST` (default 127.0.0.1), `PORT` (default 8027), `DATA_DIR` and `RELOAD`.

## Events

Each event is a folder in the data directory, named with a short id such as `djangocon-europe-2027` (lowercase letters, digits and dashes). Any folder with a `teams.json` is an event. The page shows an **Event** picker when there is more than one, and keeps the choice in the address (`?event=<id>`), so links and bookmarks open the right event.

To add an event, create its folder with a `teams.json` and an `event.json`, then set up its sheet sync (below).

`event.json` holds what the emails and the Share image say about the event. Everything but `name` is optional:

```json
{
  "name": "DjangoCon Europe 2027",
  "place": "Innsbruck",
  "website": "2027.djangocon.eu",
  "organisers": "2027@djangocon.eu",
  "signature": "Afonso Santos\nDjangoCon Europe 2027 volunteer team",
  "logo": { "light": "assets/logo-light-bg.svg", "dark": "assets/logo-dark-bg.svg" },
  "stylesheet": "css/events/pycon-portugal-2027.css",
  "nearby": "innsbruck|austria|vienna|munich",
  "dateOrder": "mdy",
  "programTeam": "programme"
}
```

- `organisers`: CC on welcome emails, and To on group emails.
- `logo`: images under `static/`, for light and dark backgrounds. Without one, the page shows the event's name.
- `stylesheet`: a CSS file under `static/` loaded after `app.css`, with the event's colours and fonts (see `static/css/events/`). Without one, the page uses the DjangoCon Europe palette.
- `nearby`: places, as a regular expression, for Autopilot's "lives nearby" signal.
- `dateOrder`: `mdy` for a sheet in English (the default), `dmy` for one in Portuguese.
- `programTeam`: the team that the sheet's Program Team tab fills.

## Deployment

The server polls this repo's `main` branch every minute (`deploy/deploy.sh`, run by the systemd timer in `deploy/`). When there is a new commit it checks it out, runs `uv sync` and restarts the service. Nothing has to reach the server from outside, so it can stay on a private network.

## Views

- **Seats**: teams, their leads and members, with Gravatar photos (initials when someone has none). You can add people from the row at the bottom of each team (anyone can be in several teams, or lead several) and see who is still waiting for a seat. Showing a photo sends a hash of that person's email to gravatar.com, for seated people only.
- **Autopilot**: suggests seats for the applicants who are still waiting. It looks at who the organisers marked in the sheet's Selected column, then fills each team towards a target size. Nothing changes until you press Apply.
- **Share**: a compact image of every team, to copy or download for WhatsApp.
- **Check-in**: one table with everyone, grouped by team, to print (or save as a PDF) and tick people off as they arrive at the venue: a box, the name, the role, and room to write the time and a note. Each team has its leads first, then everyone by name; someone in several teams is listed under each of them. People who declined are left out, and the table ends with a few empty lines for people who join on the day. Only the sheet is printed, on white paper whatever the theme, with the title once and the column names on every page.
- **Replies**: welcome emails written from each person's seat. Queued emails are turned into Gmail drafts by Claude. This view also tracks who was emailed and who confirmed.
- **Group email**: one email to members and leads, members only, or leads only, in the teams you pick. It goes to the event's `organisers` address with everyone in BCC, and leaves out people who declined. **Not selected** writes the answer for applicants without a seat, and skips anyone who was already told. Queued emails are turned into Gmail drafts by Claude.

## Layout

```
src/dashboard/        FastAPI backend
  app.py              routes: GET /api/events, and per event under /api/events/{event}/: data, stores/{name}, teams/{id}/target, sheet, sync-sheet
  models.py           shapes of the files the page saves; a save that doesn't match is refused
  storage.py          the events, and reading and writing their folders (atomic writes)
  sheets.py           Google Sheets sync through each event's Apps Script
  config.py           paths and settings (HOST, PORT, DATA_DIR, RELOAD)
static/               the page, no build step
  index.html
  css/app.css         site palette and fonts (from 2027.djangocon.eu)
  js/main.js          picks the event, loads its data, tabs, header buttons
  js/state.js         people and seats built from the data; seat changes; the event's details
  js/api.js, dom.js   server calls and DOM helpers
  js/views/*.js       one module per tab
deploy/               systemd units and the pull-and-restart script for the server
tests/                API tests, run on fake data (tests/fixtures)
```

## Data

Everything lives in the data directory (`DATA_DIR`), one folder per event, as JSON plus the form responses as CSV, so Claude can edit the files directly. It holds applicants' personal data, so it is gitignored and kept only on the server, never committed.

| File (in each event's folder) | What it holds | Who changes it |
|---|---|---|
| `event.json` | Name, place, website, organisers' address, signature, logo | Edited by hand |
| `teams.json` | Teams, website credits, Program Team tab, Autopilot targets | Edited by hand; the sync updates the Program Team tab |
| `sheet.csv` | Volunteer form responses | "Update from Google Sheets" or "Import CSV" |
| `overrides.json` | Seat changes made in the dashboard | The dashboard |
| `replies.json` | Emails written, queued, sent and confirmed | The dashboard and Claude |
| `group.json` | Group emails: the one being written, and those queued, drafted and sent | The dashboard and Claude |
| `emails.json` | Organiser email threads to answer. A thread with `"applicant": true` is someone who applied by email instead of the form: they wait for a seat like a form applicant, for the team in `suggest.team` | Claude |
| `sync.env` | The sheet sync's URL and key (never sent to the page) | Edited by hand |

The page has no login. Keep the server on a private network.

## Google Sheets sync

See [`sheets-sync/README.md`](sheets-sync/README.md). Each event's sheet gets its own copy of the script, with its own key, and the URL and key go in that event's `sync.env`.

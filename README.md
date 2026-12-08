# DjangoCon Europe 2027 volunteer seats

A local dashboard for organising DjangoCon Europe 2027 volunteers into teams.

```sh
uv run server.py   # http://localhost:8027
```

It has no dependencies beyond the Python standard library.

## Views

- **Seats**: teams, their leads and members. You can add people (anyone can be in several teams, or lead several), drag them between teams, and see who is still waiting for a seat.
- **Autopilot**: suggests seats for the applicants who are still waiting. It looks at who the organisers marked in the sheet's Selected column, then fills each team towards a target size. Nothing changes until you press Apply.
- **Share**: a compact image of every team, to copy or download for WhatsApp.
- **Check-in**: mark people as arrived on each conference day.
- **Replies**: welcome emails written from each person's seat. Queued emails are turned into Gmail drafts by Claude. This view also tracks who was emailed and who confirmed.

## Data

Everything lives in `data/`:

| File | What it holds | Who changes it |
|---|---|---|
| `sheet.csv` | Volunteer form responses | "Update from Google Sheets" or "Import CSV" |
| `teams.json` | Teams, website credits, Program Team tab, Autopilot targets | Edited by hand; the sync updates the Program Team tab |
| `overrides.json` | Seat changes made in the dashboard | The dashboard |
| `replies.json` | Emails written, queued, sent and confirmed | The dashboard and Claude |
| `checkin.json` | Arrivals per conference day | The dashboard |
| `emails.json` | Organiser email threads to answer | Claude |
| `event.json` | Conference day names and email signature | Edited by hand |

This repo contains applicants' personal data, so keep it private.

## Google Sheets sync

See [`sheets-sync/README.md`](sheets-sync/README.md). The sync URL and key go in `.env`, which is gitignored together with the filled-in `sheets-sync/Code.gs`.

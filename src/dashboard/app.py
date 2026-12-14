"""The API and the static page. One dashboard serves several events; each has its own folder in DATA_DIR.

    GET  /api/events                              the events: [{id, name}]
    GET  /api/events/{event}/data                 everything the page needs for one event, in one request
    PUT  /api/events/{event}/stores/{name}        save overrides, replies or group (checked against models.py)
    PUT  /api/events/{event}/teams/{id}/target    set a team's size in teams.json
    PUT  /api/events/{event}/sheet                import a CSV export of the form (replaces sheet.csv)
    POST /api/events/{event}/sync-sheet           pull the sheet through the event's Apps Script
"""

import json

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError

from dashboard import storage
from dashboard.config import settings
from dashboard.models import STORES
from dashboard.sheets import SyncError, sync_from_sheets

MAX_BODY = 2 * 1024 * 1024

app = FastAPI(title="Volunteer seats", docs_url=None, redoc_url=None, openapi_url=None)
api = APIRouter(prefix="/api/events/{event}")


@app.middleware("http")
async def no_cache(request: Request, call_next):
    # The data changes underneath the page (Claude edits the data folder directly), so never serve a stale copy.
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/events")
def get_events() -> list[dict[str, str]]:
    return storage.events()


@api.get("/data")
def get_data(event: str) -> dict:
    teams = storage.read_json(event, "teams.json")
    return {
        "teams": teams,
        "emails": storage.read_json(event, "emails.json", {"threads": []}),
        "event": storage.read_json(event, "event.json", {}),
        "sheet": storage.parse_sheet(storage.read_text(event, "sheet.csv")),
        "overrides": storage.read_json(event, "overrides.json", {}),
        "replies": storage.read_json(event, "replies.json", {}),
        "group": storage.read_json(event, "group.json", {}),
    }


async def _body(request: Request) -> bytes:
    body = await request.body()
    if len(body) > MAX_BODY:
        raise HTTPException(413, "That's too large to save.")
    return body


@api.put("/stores/{name}")
async def put_store(event: str, name: str, request: Request) -> dict:
    storage.event_dir(event)
    model = STORES.get(name)
    if model is None:
        raise HTTPException(404, f"No store called {name!r}.")
    try:
        data = json.loads(await _body(request))
        model.model_validate(data)
    except json.JSONDecodeError as exc:
        raise HTTPException(400, f"Not saved: that isn't JSON ({exc}).") from exc
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first["loc"])
        raise HTTPException(400, f"Not saved: {where}: {first['msg']}") from exc
    # Write what the page sent, as sent: validating only checks it, so key order (and diffs) stay stable.
    storage.write_json(event, name + ".json", data)
    return {"ok": True}


class Target(BaseModel):
    target: int | None = Field(ge=0, le=99)  # None: no size, Autopilot doesn't fill the team


@api.put("/teams/{team_id}/target")
def put_team_target(event: str, team_id: str, body: Target) -> dict:
    """Set a team's size (Autopilot's "Team sizes to fill toward"); the only part of teams.json the page changes."""
    teams = storage.read_json(event, "teams.json")
    team = next((t for t in teams["teams"] if t["id"] == team_id), None)
    if team is None:
        raise HTTPException(404, f"No team called {team_id!r}.")
    if body.target is None:
        team.pop("target", None)
    else:
        team["target"] = body.target
    storage.write_json(event, "teams.json", teams)
    return {"ok": True}


@api.put("/sheet")
async def put_sheet(event: str, request: Request) -> dict:
    storage.event_dir(event)
    try:
        text = (await _body(request)).decode("utf-8")
    except UnicodeDecodeError as exc:
        raise HTTPException(400, "That file isn't UTF-8 text.") from exc
    if not storage.is_form_export(text):
        raise HTTPException(400, "That file doesn't look like the volunteer form export (first column should be the form's Timestamp).")
    storage.write_text(event, "sheet.csv", text)
    return {"ok": True, "rows": len(storage.parse_sheet(text))}


@api.post("/sync-sheet")
def post_sync_sheet(event: str) -> dict:
    try:
        return sync_from_sheets(event)
    except SyncError as exc:
        raise HTTPException(400, str(exc)) from exc


app.include_router(api)


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    # The page shows `error` as-is.
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


@app.exception_handler(storage.NoSuchEvent)
async def no_such_event(request: Request, exc: storage.NoSuchEvent):
    return JSONResponse({"error": f"No event called {str(exc)!r}."}, status_code=404)


app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="static")

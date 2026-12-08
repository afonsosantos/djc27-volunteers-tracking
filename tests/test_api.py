import json

from dashboard import sheets


def test_page_is_served(client):
    r = client.get("/")
    assert r.status_code == 200
    assert '<script type="module" src="js/main.js">' in r.text
    assert r.headers["cache-control"] == "no-store"


def test_api_docs_are_off(client):
    for path in ("/api/docs", "/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404


def test_data_has_everything_the_page_needs(client):
    d = client.get("/api/data").json()
    assert {"teams", "emails", "event", "sheet", "overrides", "replies", "group"} <= d.keys()
    assert [r["Email"] for r in d["sheet"]] == ["ana@example.com", "bo@example.com"]
    assert d["overrides"] == {} and d["group"] == {}  # missing stores come back empty


def test_saving_a_store_writes_the_file(client, data_dir):
    body = {"add": [{"id": "bo@example.com", "team": "communications", "role": "member"}], "remove": [], "role": {}}
    assert client.put("/api/stores/overrides", json=body).json() == {"ok": True}
    assert json.loads((data_dir / "overrides.json").read_text()) == body


def test_extra_fields_written_by_claude_survive_a_save(client, data_dir):
    replies = {"bo@example.com": {"status": "drafted", "to": ["bo@example.com"], "gmailDraftId": "r1", "draftUrl": "https://mail.google.com/x"}}
    client.put("/api/stores/replies", json=replies)
    saved = json.loads((data_dir / "replies.json").read_text())
    assert saved["bo@example.com"]["gmailDraftId"] == "r1"


def test_saving_keeps_the_key_order(client, data_dir):
    raw = '{"bo@example.com": {"id": "bo@example.com", "name": "Bo", "status": "sent"}}'
    client.put("/api/stores/replies", content=raw)
    assert list(json.loads((data_dir / "replies.json").read_text())["bo@example.com"]) == ["id", "name", "status"]


def test_a_bad_store_is_refused_and_not_written(client, data_dir):
    r = client.put("/api/stores/replies", json={"bo@example.com": {"status": "maybe"}})
    assert r.status_code == 400
    assert "status" in r.json()["error"]
    assert not (data_dir / "replies.json").exists()


def test_unknown_store_is_404(client):
    assert client.put("/api/stores/teams", json={}).status_code == 404


def test_group_email_shape(client, data_dir):
    group = {"draft": None, "emails": [{"id": "g1", "status": "queued", "audience": "leads", "teams": ["coc"],
                                        "subject": "Hi", "body": "Hello", "to": ["2027@djangocon.eu"], "bcc": ["a@b.c"]}]}
    assert client.put("/api/stores/group", json=group).status_code == 200
    group["emails"][0]["audience"] = "unseated"  # the "not selected" email
    assert client.put("/api/stores/group", json=group).status_code == 200
    assert client.put("/api/stores/group", json={"emails": [{"id": "g1", "status": "queued"}]}).status_code == 400


def test_team_target_is_saved_to_teams_json(client, data_dir):
    assert client.put("/api/teams/sponsors/target", json={"target": 6}).json() == {"ok": True}
    teams = json.loads((data_dir / "teams.json").read_text())
    assert next(t for t in teams["teams"] if t["id"] == "sponsors")["target"] == 6
    client.put("/api/teams/sponsors/target", json={"target": None})
    teams = json.loads((data_dir / "teams.json").read_text())
    assert "target" not in next(t for t in teams["teams"] if t["id"] == "sponsors")


def test_team_target_is_checked(client):
    assert client.put("/api/teams/nope/target", json={"target": 3}).status_code == 404
    assert client.put("/api/teams/sponsors/target", json={"target": -1}).status_code == 422
    assert client.put("/api/teams/sponsors/target", json={"target": 500}).status_code == 422


def test_csv_import_checks_it_is_the_form(client, data_dir):
    assert client.put("/api/sheet", content="Name,Email\nx,y\n").status_code == 400
    r = client.put("/api/sheet", content="Timestamp,Email\n1/1/2027,z@example.com\n")
    assert r.json() == {"ok": True, "rows": 1}


def test_sync_without_setup_explains_what_to_do(client, monkeypatch):
    monkeypatch.setattr(sheets, "load_env", lambda: {})
    r = client.post("/api/sync-sheet")
    assert r.status_code == 400
    assert "SHEETS_SYNC_URL" in r.json()["error"]


def test_sync_reports_new_rows_and_selected_changes(client, data_dir, monkeypatch):
    new_sheet = (data_dir / "sheet.csv").read_text().replace("Communications: social,,", "Communications: social,,yes") + \
        "1/4/2027 9:00:00,cy@example.com,Cy,Program: talks,,\n"
    tabs = {sheets.FORM_TAB: new_sheet, sheets.PROGRAM_TAB: "Name,Email\nAna,ana@example.com\n"}
    monkeypatch.setattr(sheets, "load_env", lambda: {"SHEETS_SYNC_URL": "https://x", "SHEETS_SYNC_KEY": "k"})
    monkeypatch.setattr(sheets, "fetch_tab", lambda url, key, sheet: tabs[sheet])
    j = client.post("/api/sync-sheet").json()
    assert j["rows"] == 3 and j["newRows"] == 1
    assert j["selectedChanges"] == [{"email": "bo@example.com", "from": "", "to": "yes"}]
    assert json.loads((data_dir / "teams.json").read_text())["programTeamTab"] == ["ana@example.com"]

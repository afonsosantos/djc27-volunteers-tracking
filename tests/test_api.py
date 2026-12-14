import json

from conftest import EVENT, OTHER

from dashboard import sheets

API = f"/api/events/{EVENT}"


def test_page_is_served(client):
    r = client.get("/")
    assert r.status_code == 200
    assert '<script type="module" src="js/main.js">' in r.text
    assert r.headers["cache-control"] == "no-store"


def test_every_tab_has_its_view_and_module(client):
    page = client.get("/").text
    for view in ("seats", "autopilot", "share", "checkin", "replies", "group"):
        assert f'data-view="{view}"' in page
        assert f'id="view-{view}"' in page
        assert client.get(f"/js/views/{view}.js").status_code == 200


def test_api_docs_are_off(client):
    for path in ("/api/docs", "/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404


def test_events_are_the_folders_with_teams(client):
    assert client.get("/api/events").json() == [{"id": EVENT, "name": "Conf 2027"}, {"id": OTHER, "name": "Other 2027"}]


def test_unknown_or_unsafe_event_is_404(client):
    for event in ("nope", "not-an-event", "..", "Conf-2027", "a.b"):
        r = client.get(f"/api/events/{event}/data")
        assert r.status_code == 404, event
    assert client.put("/api/events/nope/stores/overrides", json={}).status_code == 404
    assert client.put("/api/events/nope/sheet", content="Timestamp\n").status_code == 404


def test_data_has_everything_the_page_needs(client):
    d = client.get(f"{API}/data").json()
    assert {"teams", "emails", "event", "sheet", "overrides", "replies", "group"} <= d.keys()
    assert d["event"]["name"] == "Conf 2027"
    assert [r["Email"] for r in d["sheet"]] == ["ana@example.com", "bo@example.com"]
    assert d["overrides"] == {} and d["group"] == {}  # missing stores come back empty


def test_events_keep_their_data_apart(client, data_root):
    body = {"add": [{"id": "bo@example.com", "team": "communications", "role": "member"}], "remove": [], "role": {}}
    client.put(f"{API}/stores/overrides", json=body)
    assert not (data_root / OTHER / "overrides.json").exists()
    other = client.get(f"/api/events/{OTHER}/data").json()
    assert other["overrides"] == {} and other["sheet"] == []


def test_saving_a_store_writes_the_file(client, data_dir):
    body = {"add": [{"id": "bo@example.com", "team": "communications", "role": "member"}], "remove": [], "role": {}}
    assert client.put(f"{API}/stores/overrides", json=body).json() == {"ok": True}
    assert json.loads((data_dir / "overrides.json").read_text()) == body


def test_extra_fields_written_by_claude_survive_a_save(client, data_dir):
    replies = {"bo@example.com": {"status": "drafted", "to": ["bo@example.com"], "gmailDraftId": "r1", "draftUrl": "https://mail.google.com/x"}}
    client.put(f"{API}/stores/replies", json=replies)
    saved = json.loads((data_dir / "replies.json").read_text())
    assert saved["bo@example.com"]["gmailDraftId"] == "r1"


def test_saving_keeps_the_key_order(client, data_dir):
    raw = '{"bo@example.com": {"id": "bo@example.com", "name": "Bo", "status": "sent"}}'
    client.put(f"{API}/stores/replies", content=raw)
    assert list(json.loads((data_dir / "replies.json").read_text())["bo@example.com"]) == ["id", "name", "status"]


def test_a_bad_store_is_refused_and_not_written(client, data_dir):
    r = client.put(f"{API}/stores/replies", json={"bo@example.com": {"status": "maybe"}})
    assert r.status_code == 400
    assert "status" in r.json()["error"]
    assert not (data_dir / "replies.json").exists()


def test_unknown_store_is_404(client):
    assert client.put(f"{API}/stores/teams", json={}).status_code == 404


def test_group_email_shape(client, data_dir):
    group = {"draft": None, "emails": [{"id": "g1", "status": "queued", "audience": "leads", "teams": ["coc"],
                                        "subject": "Hi", "body": "Hello", "to": ["2027@example.com"], "bcc": ["a@b.c"]}]}
    assert client.put(f"{API}/stores/group", json=group).status_code == 200
    group["emails"][0]["audience"] = "unseated"  # the "not selected" email
    assert client.put(f"{API}/stores/group", json=group).status_code == 200
    assert client.put(f"{API}/stores/group", json={"emails": [{"id": "g1", "status": "queued"}]}).status_code == 400


def test_team_target_is_saved_to_teams_json(client, data_dir):
    assert client.put(f"{API}/teams/sponsors/target", json={"target": 6}).json() == {"ok": True}
    teams = json.loads((data_dir / "teams.json").read_text())
    assert next(t for t in teams["teams"] if t["id"] == "sponsors")["target"] == 6
    client.put(f"{API}/teams/sponsors/target", json={"target": None})
    teams = json.loads((data_dir / "teams.json").read_text())
    assert "target" not in next(t for t in teams["teams"] if t["id"] == "sponsors")


def test_team_target_is_checked(client):
    assert client.put(f"{API}/teams/nope/target", json={"target": 3}).status_code == 404
    assert client.put(f"{API}/teams/sponsors/target", json={"target": -1}).status_code == 422
    assert client.put(f"{API}/teams/sponsors/target", json={"target": 500}).status_code == 422


def test_csv_import_checks_it_is_the_form(client, data_dir):
    assert client.put(f"{API}/sheet", content="Name,Email\nx,y\n").status_code == 400
    r = client.put(f"{API}/sheet", content="Timestamp,Email\n1/1/2027,z@example.com\n")
    assert r.json() == {"ok": True, "rows": 1}


def test_a_portuguese_form_export_is_accepted(client):
    r = client.put(f"{API}/sheet", content="Carimbo de data/hora,Name,Email\n14/12/2026 18:41:10,Zé,ze@example.com\n")
    assert r.json() == {"ok": True, "rows": 1}
    row = client.get(f"{API}/data").json()["sheet"][0]
    assert row["Timestamp"] == "14/12/2026 18:41:10" and "Carimbo de data/hora" not in row


def test_sync_without_setup_explains_what_to_do(client):
    r = client.post(f"{API}/sync-sheet")  # the fake event has no sync.env
    assert r.status_code == 400
    assert "SHEETS_SYNC_URL" in r.json()["error"] and f"{EVENT}/sync.env" in r.json()["error"]


def test_sync_reads_the_event_settings_and_reports_changes(client, data_dir, monkeypatch):
    (data_dir / "sync.env").write_text("SHEETS_SYNC_URL=https://x\nSHEETS_SYNC_KEY=k\n")
    new_sheet = (data_dir / "sheet.csv").read_text().replace("Communications: social,,", "Communications: social,,yes") + \
        "1/4/2027 9:00:00,cy@example.com,Cy,Program: talks,,\n"
    tabs = {sheets.FORM_TAB: new_sheet, sheets.PROGRAM_TAB: "Name,Email\nAna,ana@example.com\n"}
    monkeypatch.setattr(sheets, "fetch_tab", lambda url, key, sheet: tabs[sheet])
    j = client.post(f"{API}/sync-sheet").json()
    assert j["rows"] == 3 and j["newRows"] == 1
    assert j["selectedChanges"] == [{"email": "bo@example.com", "from": "", "to": "yes"}]
    assert json.loads((data_dir / "teams.json").read_text())["programTeamTab"] == ["ana@example.com"]


def test_sync_can_use_other_tab_names_and_skip_the_program_tab(client, data_root, monkeypatch):
    d = data_root / OTHER
    (d / "sync.env").write_text("SHEETS_SYNC_URL=https://y\nSHEETS_SYNC_KEY=k\nFORM_TAB=Respostas\nPROGRAM_TAB=\n")
    asked = []

    def fetch(url, key, sheet):
        asked.append(sheet)
        return "Timestamp,Email\n1/1/2027,z@example.com\n"

    monkeypatch.setattr(sheets, "fetch_tab", fetch)
    j = client.post(f"/api/events/{OTHER}/sync-sheet").json()
    assert asked == ["Respostas"] and j["rows"] == 1 and j["programTeam"] is None


def test_the_sync_key_is_never_sent_to_the_page(client, data_dir):
    (data_dir / "sync.env").write_text("SHEETS_SYNC_URL=https://x\nSHEETS_SYNC_KEY=secret-key\n")
    assert "secret-key" not in client.get(f"{API}/data").text
    assert client.get(f"/{EVENT}/sync.env").status_code == 404

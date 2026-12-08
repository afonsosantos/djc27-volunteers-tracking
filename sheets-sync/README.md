# Google Sheets sync

The dashboard's **Update from Google Sheets** button pulls the volunteer form
responses and the "Program Team" tab from the private Google Sheet through a
small Apps Script that runs as you. It only reads the sheet and never changes it.

## One-time setup (about 2 minutes)

1. Open the sheet "Volunteer Application - DjangoCon Europe 2027 (Responses)".
2. **Extensions → Apps Script**. Replace the contents of `Code.gs` with
   `sheets-sync/Code.gs` from this folder. That file already contains your
   secret key; don't share or commit it. `Code.gs.template` is the same script
   without the key.
3. **Deploy → New deployment →** type **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Authorise it when Google asks (it only needs to read this spreadsheet).
5. Copy the **Web app URL** (ends in `/exec`) and paste it after
   `SHEETS_SYNC_URL=` in `.env` in the dashboard folder.
6. Click **Update from Google Sheets** in the dashboard. You don't need to
   restart the server, because it reads `.env` on every click.

## Security

The web app URL alone returns `forbidden`. Only a request that also has the
key from `.env` gets the data. To rotate the key, generate a new one, put it
in both `.env` and the script, and deploy a new version
(**Deploy → Manage deployments → Edit → New version**).

If you edit the script later, deploy a new version the same way. Otherwise
Google keeps serving the old version.

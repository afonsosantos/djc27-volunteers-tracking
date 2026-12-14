# Google Sheets sync

The dashboard's **Update from Google Sheets** button pulls an event's volunteer
form responses (and, for DjangoCon, the "Program Team" tab) from its private
Google Sheet through a small Apps Script that runs as you. It only reads the
sheet and never changes it. Each event's sheet has its own copy of the script,
with its own key.

## Setting up an event (about 2 minutes)

1. Make a key: `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`.
2. Open the event's responses sheet, then **Extensions → Apps Script**. Replace
   the contents of `Code.gs` with `Code.gs.template` from this folder, and put
   the key in place of `__SHEETS_SYNC_KEY__`. Don't share or commit the filled-in
   script.
3. **Deploy → New deployment →** type **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Authorise it when Google asks (it only needs to read this spreadsheet).
5. In the event's folder in the data directory, write `sync.env`:

   ```
   SHEETS_SYNC_URL=<the web app URL, ending in /exec>
   SHEETS_SYNC_KEY=<the key>
   # only when the sheet differs from the defaults:
   FORM_TAB=Respostas do Formulário 1
   PROGRAM_TAB=
   ```

   `FORM_TAB` is the responses tab (default `Form Responses 1`; a sheet in
   Portuguese calls it `Respostas do Formulário 1`). `PROGRAM_TAB` is the
   Program Team tab (default `Program Team`); leave it empty when the sheet has
   none.
6. Click **Update from Google Sheets** in the dashboard. You don't need to
   restart the server, because it reads `sync.env` on every click.

## Security

The web app URL alone returns `forbidden`. Only a request that also has the
key from `sync.env` gets the data, and `sync.env` is never sent to the page.
To rotate a key, generate a new one, put it in both `sync.env` and the script,
and deploy a new version (**Deploy → Manage deployments → Edit → New version**).

If you edit the script later, deploy a new version the same way. Otherwise
Google keeps serving the old version.

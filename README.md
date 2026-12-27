# Khata

A payments dashboard for any business whose books live in TallyPrime. It shows, at a glance:

- **Still to receive from customers**: what each customer owes, how much of it is late, and by how long.
- **Received this year**: payments in, month by month, against what was invoiced (with optional year-on-year comparison).
- **Still to pay suppliers**: open supplier bills, which are overdue, and what falls due this week.
- **In the bank**: the closing balance of the bank and cash ledgers.

Every customer and supplier has its own page with open bills, payment reminders for overdue invoices, and a running statement. GST & TDS ledgers and Tally cost-centre profit are included too.

![Overview](docs/overview-light.png)

## Screenshots

Taken from the running app on the made-up sample data (an influencer agency example; Khata automatically uses "Clients / Influencers / Campaigns" when the books have an `Influencers` group and no group override is set).

| Customers / Clients | Suppliers / Influencers |
|---|---|
| ![Clients page](docs/clients-light.png) | ![Influencers page](docs/influencers-light.png) |

| One party's statement | Dark mode | Phone |
|---|---|---|
| ![Client statement](docs/party-light.png) | ![Dark mode](docs/overview-dark.png) | ![Phone](docs/mobile.png) |

> All names and figures in `data/sample.json` and the screenshots are made up.

## How the data gets here

```
TallyPrime (port 9000)  ->  agent/tally_sync.py  ->  POST /api/tally/sync  ->  data/books.json  ->  dashboard
```

The sync agent runs on the machine that has your TallyPrime company open. It asks Tally for
groups, ledgers, vouchers with all their ledger lines (and optional cost centres), and the Bills Receivable / Bills Payable reports over Tally's XML interface and
pushes them as gzipped JSON to the dashboard with a bearer token. Until the first sync, the dashboard shows
the sample data with a banner saying so.

Every push is a complete snapshot from 1 April (or `SYNC_FROM`), so edits, deletions and back-dated
entries always come through, and a server that loses its data refills on the next push. One copy per
day is kept for the last 30 days on the **History** page (`/history`), where the owner can restore a past
copy (and undo a restore); the next sync from Tally replaces a restored copy. Between
pushes the agent only asks Tally whether anything changed, with a full read at least every hour.

The agent refuses to send anything if Tally's answer is empty or the company isn't open. The
dashboard warns when entries don't add up to Tally's closing balances, and when nothing has arrived
for `STALE_AFTER_HOURS` (default 24 hours).

### What the books need in Tally

- **Bill-wise details on** for customer and supplier ledgers, so every receipt and payment is matched to an invoice.
- Customers under `Sundry Debtors`. Suppliers under `Sundry Creditors`. Bank and cash under `Bank Accounts` / `Cash-in-Hand`. Subgroups of these count too.
- **Existing agency books**: if no payable group override is set and the books contain a ledger group named `Influencers`, Khata counts only that group for payables and uses the words `client / clients`, `influencer / influencers`, and `campaign / campaigns` automatically.

Where Tally has no bill-wise data for a party with a balance, the dashboard falls back to matching
payments to the oldest invoices first, and says so in a footnote.

## Running it

```bash
npm install
npm run dev            # http://localhost:3000/overview, shows sample data
```

Production:

```bash
npm run build
SYNC_TOKEN=some-long-secret DASHBOARD_PASSWORD=another-secret npm start
```

Or with Docker. Put `SYNC_TOKEN=` and `DASHBOARD_PASSWORD=` lines in a file called `khata.env`:

```bash
docker build -t khata .
docker run -d --name khata --restart unless-stopped --env-file khata.env -v khata-data:/data -p 3000:3000 khata
```

The books are stored in the `khata-data` volume, so the host must keep its disk.

On Vercel, connect a **private** Blob store to the project and set `SYNC_TOKEN` and
`DASHBOARD_PASSWORD`. The books are then kept in the store. The agent gzips each sync so a full
year of books stays well under Vercel's 4.5 MB request limit (and falls back to plain JSON if an
older server rejects gzip). Set these for Production only, so preview deployments show sample data
and never the real books.

### Syncing from the Tally PC

Download `KhataSync.exe` from the [releases page](https://github.com/Aditya190803/khata/releases) on
the Windows PC where TallyPrime runs. It needs no Python install.

1. Open your company in TallyPrime with its HTTP server on (port 9000).
2. Double-click `KhataSync.exe`. Windows SmartScreen may warn because the exe is unsigned; click **More info**, then **Run anyway**.
3. Enter the exact company name from Tally, your dashboard address (for example `https://your-dashboard`), and the sync token. Click **Save**.
4. Compare the totals shown with Tally's Group Summary and Bills Receivable / Payable. Nothing is sent until you click **Totals match, start syncing**.

Once approved, Khata Sync sits in the Windows tray (green when synced, amber while waiting, red on error) and starts automatically when you sign in. Settings and logs live in `%APPDATA%\Khata\`. Right-click the tray icon to sync now, check totals again, open the dashboard, edit settings, view the log, or install an update. When running as `KhataSync.exe`, it checks GitHub releases at most once a day (never installing without a click, verifying the published SHA-256 digest before replacing itself), and the check can be turned off in the tray menu or with `check_updates = no` in `khata.ini`.

#### Building `KhataSync.exe`

On Windows with Python 3.9+, run:

```powershell
powershell -ExecutionPolicy Bypass -File agent/build_exe.ps1
```

It creates a local virtual environment at `agent/.venv`, installs pinned dependencies, and writes `dist/KhataSync.exe`.

#### Running the Python script directly (alternative)

If you prefer a terminal over the tray app, `agent/tally_sync.py` uses only the Python standard library:

- Copy `agent/khata.example.ini` to `agent/khata.ini` and fill in the company name, dashboard URL, and sync token.
- `python agent/tally_sync.py --check` prints totals to compare with Tally and sends nothing.
- `python agent/tally_sync.py --once` pushes once; `python agent/tally_sync.py` runs in a loop every 5 minutes.

`khata.ini` holds the token, so keep it private; git ignores it. Every setting is listed in
[`agent/khata.example.ini`](agent/khata.example.ini). Environment variables of the same name in
capitals (`SYNC_TOKEN`) win over the file.

To try the whole chain without Tally, run `python agent/mock_tally.py` (a stand-in that serves the
sample data on port 9000) and point the agent at your local dashboard.

### Server settings

These are environment variables on the machine that runs the dashboard.

| Variable | What it does | Default |
|---|---|---|
| `SYNC_TOKEN` | Bearer token the sync agent must send. Stays valid until the owner creates a replacement token on `/sync-token` (stored only as a hash). | unset |
| `DASHBOARD_PASSWORD` | Password for the owner sign-in (the sync and health endpoints are exempt). `/` is a public page that never shows your books. Changing the password signs everyone out. In production the dashboard stays shut without it once `SYNC_TOKEN` is set. | unset |
| `DASHBOARD_USER` | Username for the owner password. | `agency` |
| `ACCOUNTANT_PASSWORD` | Optional second password for a read-only accountant login (can view and export, cannot restore history or change the sync token). | unset |
| `ACCOUNTANT_USER` | Username for the accountant login. | `accountant` |
| `DATA_DIR` | Where synced books and state are stored. | `data` |
| `CUSTOMER_GROUPS` (or `CLIENT_GROUPS`) | Comma-separated Tally groups that hold customers. | `Sundry Debtors` |
| `SUPPLIER_GROUPS` (or `INFLUENCER_GROUPS`) | Comma-separated Tally groups that hold suppliers. When unset and the books contain an `Influencers` group, only `Influencers` is counted. | `Sundry Creditors` |
| `BANK_GROUPS` | Groups counted as money in the bank. Add `Bank OD A/c` if you run on an overdraft. | `Bank Accounts,Cash-in-Hand` |
| `TAX_GROUPS` | Groups counted on the GST & TDS summary page. | `Duties & Taxes` |
| `CUSTOMER_CREDIT_DAYS` (or `CLIENT_CREDIT_DAYS`), `SUPPLIER_CREDIT_DAYS` (or `INFLUENCER_CREDIT_DAYS`) | Due date for a bill that has none (fallback matching only). | `30`, `15` |
| `CUSTOMER_LABEL`, `CUSTOMERS_LABEL`, `SUPPLIER_LABEL`, `SUPPLIERS_LABEL`, `COST_CENTRE_LABEL`, `COST_CENTRES_LABEL` | Override the singular/plural labels shown across the dashboard and exports. | `customer/customers`, `supplier/suppliers`, `cost centre/cost centres` (or agency words when auto-detected) |
| `STALE_AFTER_HOURS` | Hours after the last sync before the dashboard warns and `/api/health` reports `stale`. | `24` |

`GET /api/health` is public and returns only `{"status":"ok"}` (HTTP 200) or `{"status":"stale"}` / `{"status":"never synced"}` (HTTP 503), with no names or figures, so any uptime monitor can alert when syncing stops.

`npm test` runs the tests. `npm run sample` regenerates the made-up sample data.

## Download page

`/download` on the dashboard links to the tray app's release, with setup steps and the address to
paste into the app. After releasing a new app version, update `VERSION` in `app/(dashboard)/download/page.tsx` and `APP_VERSION` in `agent/app_update.py`.

## Status

- The app, sync endpoint and dashboard were tested end to end with TallyPrime 7.1 in Educational Mode
  on a small set of dummy books. Every total matched.
- It has not been run on a full year of real books or on other Tally versions. Compare the totals the
  app shows with Tally before you start syncing.

## Stack

Next.js 16 (App Router), React 19, TypeScript, plain CSS, hand-drawn SVG charts. No database: synced
books are kept in one JSON file or a private Vercel Blob store.

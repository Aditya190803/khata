# Khata

A payments dashboard for an ad agency whose books live in TallyPrime. It shows, at a glance:

- **Still to receive from clients**: what each brand owes, how much of it is late, and by how long.
- **Received this year**: payments in, month by month, against what was invoiced.
- **Still to pay influencers**: open influencer bills, which are overdue, and what falls due this week.
- **In the bank**: the closing balance of the bank and cash ledgers.

Every client and influencer has its own page with open bills and a running statement.

![Overview](docs/overview-light.png)

## Screenshots

Taken from the running app on the made-up sample data.

| Clients | Influencers |
|---|---|
| ![Clients page](docs/clients-light.png) | ![Influencers page](docs/influencers-light.png) |

| One client's statement | Dark mode | Phone |
|---|---|---|
| ![Client statement](docs/party-light.png) | ![Dark mode](docs/overview-dark.png) | ![Phone](docs/mobile.png) |

> All names and figures in `data/sample.json` and the screenshots are made up.

## How the data gets here

```
TallyPrime (port 9000)  ->  agent/tally_sync.py  ->  POST /api/tally/sync  ->  data/books.json  ->  dashboard
```

The sync agent runs on the machine that has the agency's TallyPrime company open. It asks Tally for
ledgers, vouchers and the Bills Receivable / Bills Payable reports over Tally's XML interface and
pushes them as JSON to the dashboard with a bearer token. Until the first sync, the dashboard shows
the sample data with a banner saying so.

### What the books need in Tally

- **Bill-wise details on** for client and influencer ledgers, so every receipt and payment is matched to an invoice.
- **One ledger per influencer**, under a group called `Influencers` (itself under Sundry Creditors).
- Clients under `Sundry Debtors`. Bank and cash under `Bank Accounts` / `Cash-in-Hand`.

If Tally sends no bill-wise data, the dashboard falls back to matching payments to the oldest
invoices first, and says so in a footnote.

## Running it

```bash
npm install
npm run dev            # http://localhost:3000, shows sample data
```

Production:

```bash
npm run build
SYNC_TOKEN=some-long-secret DASHBOARD_PASSWORD=another-secret npm start
```

On the Tally machine (Python 3, no extra packages):

```bash
SYNC_URL=https://your-dashboard/api/tally/sync SYNC_TOKEN=some-long-secret \
  TALLY_COMPANY="Your Company" python agent/tally_sync.py
```

It syncs every 5 minutes (`SYNC_EVERY`, in seconds) and reads Tally at `TALLY_URL`
(default `http://localhost:9000`).

To try the whole chain without Tally, run `python agent/mock_tally.py` (a stand-in that serves the
sample data on port 9000) and point the agent at your local dashboard.

### Settings

| Variable | What it does | Default |
|---|---|---|
| `SYNC_TOKEN` | Bearer token the sync agent must send. Sync is off when unset. | unset |
| `DASHBOARD_PASSWORD` | Turns on a browser password for the dashboard (the sync endpoint is exempt). | unset |
| `DASHBOARD_USER` | User name for that password. | `agency` |
| `DATA_DIR` | Where synced books are stored. | `data` |
| `CLIENT_GROUPS` | Comma-separated Tally groups that hold clients. | `Sundry Debtors` |
| `INFLUENCER_GROUPS` | Groups that hold influencers. | `Influencers` |
| `BANK_GROUPS` | Groups counted as money in the bank. | `Bank Accounts,Cash-in-Hand` |
| `CLIENT_CREDIT_DAYS`, `INFLUENCER_CREDIT_DAYS` | Due date for a bill that has none (fallback matching only). | `30`, `15` |

`npm run sample` regenerates the made-up sample data.

## Status

- The dashboard, sync endpoint and agent were tested end to end against the stand-in Tally server.
- The Bills Receivable / Bills Payable export has **not yet been tried against a real TallyPrime**;
  field names may need a small adjustment on first run.

## Stack

Next.js 16 (App Router), React 19, TypeScript, plain CSS, hand-drawn SVG charts. No database: synced
books are kept in one JSON file.

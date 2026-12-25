# Database

MongoDB holds the sample datasets, uploaded datasets and the app's own records. Load the four current samples from the Data page. This folder also contains legacy Sales/HR seed scripts and a verification script for those collections.

## Collections

| Collection | Written by | Contents |
|---|---|---|
| `sales` | `seed.js` | Sales records, 12 months (Oct 2025 to Sep 2026) |
| `hr_monthly` | `seedHr.js` | HR records per month, department, location and level |
| `upload_<name>` | CSV upload in the app | Rows of an uploaded CSV |
| `dataset_configs` | the app | Uploaded dataset configs and the active dataset |
| `agent_sessions` | the app | Follow-up context, deleted after 7 days |
| `audit_records` | the app | One record per query, deleted after 30 days |
| `run_summaries` | the app | One summary per question, deleted after 30 days |

### `sales` document

```json
{
  "_id": "ObjectId(...)",
  "date": "2026-09-15T00:00:00.000Z",
  "region": "South",
  "product": "Product A",
  "category": "Electronics",
  "revenue": 1200,
  "unitsSold": 2,
  "customerSegment": "Retail",
  "createdAt": "2026-09-08T15:00:00.000Z",
  "updatedAt": "2026-09-08T15:00:00.000Z"
}
```

Values: regions North, South, East, West; products A to D; categories Electronics, Software, Services; segments Retail, Enterprise, SMB.

### `hr_monthly` document

```json
{
  "_id": "ObjectId(...)",
  "month": "2026-09-01T00:00:00.000Z",
  "department": "Engineering",
  "location": "Bangalore",
  "level": "Senior",
  "payroll": 1234567,
  "hires": 4,
  "overtimeHours": 210
}
```

## Configuration

Set the connection in `backend/.env` (the scripts read the same file):

```env
MONGODB_URI=mongodb://127.0.0.1:27017/insightai
DB_NAME=insightai
```

Both default to `mongodb://127.0.0.1:27017/insightai`. Credentials are never hardcoded.

## Commands

Run from the project root.

```bash
npm run seed       # replaces the sales collection with 12 months of sales data
npm run seed:hr    # replaces hr_monthly
node database/testDb.js   # checks counts, date range and the month-over-month drop in sales
```

Seeding deletes the existing rows in that one collection. It doesn't touch uploaded datasets or the app's records.

`seed.js` gives the sales data a month-over-month drop in 2026-09 (South and Product A fall most), so the root-cause demos have something to find. The segment assignment was fixed so that Retail, Enterprise and SMB all appear. Databases seeded before that fix contain only Retail; run `npm run seed` again to correct them.

## Verification

`testDb.js` runs aggregations on `sales` and prints the results. It is a manual check, not part of `npm test`. The automated checks against the same data are in the eval suite (`npm run eval` in `backend/`).

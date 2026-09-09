# MongoDB Data Foundation — Phase 1

This module implements the MongoDB data layer for the Enterprise Agentic Analytics Platform.

---

## 🗄️ Document Schema (`sales` collection)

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

---

## ⚙️ Environment Configuration

Set the environment variable in `.env` or system environment:
```env
MONGODB_URI=mongodb://127.0.0.1:27017/agentverse
```

*Default fallback*: `mongodb://127.0.0.1:27017/agentverse`. Credentials are never hardcoded.

---

## 🚀 Commands

### Seed Data Foundation
Populates 12 months of realistic sales data with Month-over-Month decline patterns:
```bash
node database/seed.js
```

### Run Verification Tests
Runs aggregations testing document count, date range, monthly trend, regional performance, top products, category breakdown, customer segments, and MoM decline analysis:
```bash
node database/testDb.js
```

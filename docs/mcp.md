# Model Context Protocol (MCP) MongoDB Specification

## Data Access Boundary
AI Agents NEVER directly query MongoDB directly via Mongoose sockets. All data interactions pass exclusively through standard MCP tools.

## Supported Tools

### 1. `get_schema()`
Returns collection schema definitions:
```json
{
  "tables": [
    {
      "name": "sales",
      "columns": [
        { "name": "date", "type": "DATE" },
        { "name": "month", "type": "STRING" },
        { "name": "region", "type": "STRING" },
        { "name": "product", "type": "STRING" },
        { "name": "category", "type": "STRING" },
        { "name": "revenue", "type": "NUMBER" },
        { "name": "units_sold", "type": "NUMBER" },
        { "name": "customer_segment", "type": "STRING" }
      ]
    }
  ]
}
```

### 2. `execute_analytics_query(collection, pipeline)`
Executes a validated read-only aggregation pipeline:
```json
{
  "success": true,
  "columns": ["month", "revenue"],
  "rows": [{ "month": "2026-08", "revenue": 100000 }, { "month": "2026-09", "revenue": 82000 }],
  "rowCount": 2,
  "executionTimeMs": 18
}
```

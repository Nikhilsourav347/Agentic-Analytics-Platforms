# Local MCP integration

The HTTP analytics workflow calls the in-process MCP registry. The optional stdio server uses the same Query Guardian and MongoDB tools.

Set `MCP_USERNAME` and `MCP_PASSWORD` in the process environment of the local MCP caller. Supply them from the client's local secret manager when available. Use an enabled InsightAI account with only the datasets the client needs.

```powershell
npm.cmd --prefix backend run mcp
```

After building, you can run `node dist/mcp/stdioServer.js` from `backend/`. The working directory determines which `.env` file is loaded.

| Tool | Purpose |
| --- | --- |
| `list_datasets` | List datasets accessible to the account |
| `get_schema` | Inspect fields and date range of the authorized dataset |
| `execute_query` | Validate and run a read-only aggregation against an authorized collection |
| `ask_question` | Run the analytics workflow, optionally keeping context under an account-scoped session ID |

Provide `datasetId` where applicable to select an authorized dataset explicitly. Otherwise the server uses the account's active or default accessible dataset. The server checks permissions again when the account or assignment changes. Password resets invalidate an existing MCP authentication context.

The MongoDB tool applies execution time and row limits. Inline stdio output is capped at 200 rows. Keep the MCP client local when handling private data.

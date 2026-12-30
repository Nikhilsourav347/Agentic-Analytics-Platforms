# Insight Hubs

Insight Hubs group existing datasets, uploaded files and read-only MongoDB connections into an authorized workspace. The original dataset workspace and its conversations remain available alongside Hub analytics. The design draws on AWS Quick’s workspace organization and source-scoping patterns. [AWS Quick Spaces](https://docs.aws.amazon.com/quick/latest/userguide/working-with-spaces.html)

## Start on Windows

Install Node.js 20.16 or later, MongoDB and Ollama. Run these commands from the project root in PowerShell.

```powershell
npm.cmd run install:all
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Initialize-InsightAIAdmin.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-InsightAI.ps1
```

Use `Initialize-InsightAIAdmin.ps1` for a new database. Existing accounts continue to use their current credentials. Open `http://127.0.0.1:3000`. For OAuth, open the exact hostname in `INSIGHTAI_OAUTH_ORIGIN` before signing in. The three model tags remain `insightai-orchestrator:1.5b`, `insightai-query:1.5b` and `insightai-insights:1.5b` on `http://127.0.0.1:11434`. The startup script does not install weights. Use `ollama list` to check installed tags.

### Connection encryption and MongoDB

Generate a key using `node.exe -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Put the output in `INSIGHTAI_SECRET_KEY` in `backend/.env`. Store a recovery copy securely. A replacement key cannot open credentials encrypted with the previous key. Reconnect affected sources if the key is lost.

Set `HUB_MONGO_ENDPOINTS` to comma-separated literal IPv4 host and port pairs or approved Atlas SRV names. The Hub UI tests credentials and lists eligible collections from the named database. The database account must have the MongoDB `read` role for that database and no additional roles. Give it a separate data database. The application’s own accounts, audit and history database cannot be connected as a Hub source. Remote connections require TLS and `OFFLINE_MODE=false`. Atlas discovery resolves the approved SRV name, pins a public IPv4 address and opens a bounded direct connection with normal TLS certificate verification. Standard remote endpoints use an IP address covered by the server certificate. Legacy globally configured Atlas datasets are still supported.

### OAuth and offline operation

- **Google**. Enable Gmail API, Google Drive API and Calendar API as applicable. Create a web OAuth client with the appropriate consent-screen test users or organizational approval. Register `/api/integrations/gmail/callback`, `/api/integrations/google-drive/callback` and `/api/integrations/google-calendar/callback` on the configured origin. Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`. [Google OAuth for web apps](https://developers.google.com/identity/protocols/oauth2/web-server)
- **Microsoft**. Create an app registration compatible with the `common` authorization endpoint and register `/api/integrations/outlook/callback` and `/api/integrations/onedrive/callback` as web redirect URIs. Set `MICROSOFT_OAUTH_CLIENT_ID` and `MICROSOFT_OAUTH_CLIENT_SECRET`. The adapter requests delegated `Mail.Read` or `Files.Read`, plus identity and offline access. [Microsoft authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow)
- Set `INSIGHTAI_OAUTH_ORIGIN=http://localhost:3000` and `OFFLINE_MODE=false`, then restart. Example redirect URI `http://localhost:3000/api/integrations/gmail/callback`.
- Connect from **Integrations**, choose a Hub you manage and optionally enter a label, folder or calendar ID. Synchronization retains a bounded local snapshot. The new snapshot replaces the old one when content changes. Site sessions never carry client secrets or provider tokens. Disconnect deletes the local connection and cache. Google revocation is attempted when online. Manage Microsoft permissions through the Microsoft account or tenant’s consent settings.
- With `OFFLINE_MODE=true`, local database analytics, document search, previous authorized snapshots and saved analyses remain available. OAuth and external connections require internet access.

### File and retrieval limits

CSV, JSON and XLSX imports create isolated analytical collections. PDF, DOCX and UTF‑8 TXT files produce local text excerpts. Each file is limited to 5 MB, a batch to 20 files and 25 MB, and PDF extraction to 60 pages. The extractor reads text layers. Image-only PDFs require prior OCR. Folder uploads preserve relative paths.

Text is stored as bounded chunks with quantized feature-hashing vectors. Retrieval combines term overlap and vector similarity over the authorized sources. This supplies offline, citation-backed excerpts. Learned semantic embeddings and generative document synthesis remain future work. Extracted text is displayed as evidence and never used to issue tool commands.

## Verification

```powershell
npm.cmd run check
npm.cmd --prefix backend test -- --run tests/hubFeatures.test.ts
# Start a separate disposable mongod on port 27190 before running the live fixture.
npm.cmd --prefix backend run build
node.exe backend/evals/hubs.cjs
```

The fixture uses uniquely named synthetic databases for Sales, Finance, People and Operations. It compares each supported total against independently summed source data and verifies membership revocation, private-source visibility and read-only MongoDB access. Provider tests use mocked HTTP responses. Live provider consent and tenant authorization require configured credentials.

The feature checkout passed 145 backend tests, frontend and backend type checks, production builds, and the live access and stdio MCP fixture. The latter also checked the existing dataset, conversation and trace workflows.

The signed-in Chromium fixture passed desktop navigation, a cross-Hub comparison and a 390px viewport check. [Hub catalog](screenshots/v2-insight-hubs.png) · [MongoDB source setup](screenshots/v2-hub-sources.png) · [Multi-Hub results](screenshots/v2-multi-hub.png) · [Mobile Ask](screenshots/v2-mobile-ask.png)

The three live Ollama contract checks passed locally with cache disabled on an RTX 3050 A Laptop GPU with 4,094 MiB of VRAM. These single-run timings include local model loading and generation. Peak GPU memory was not measured.

| Role | Measured latency |
| --- | ---: |
| Orchestrator | 7,503 ms |
| Query | 8,197 ms |
| Insights | 8,359 ms |

The end-to-end `--quick --multi-agent` benchmark passed all four questions with all three local models and independently checked expected values.

| Benchmark case | End-to-end latency |
| --- | ---: |
| Sales total revenue | 22,664 ms |
| HR total payroll | 21,673 ms |
| Operations top receiving warehouse | 21,729 ms |
| Finance top expense department | 18,403 ms |

Provider synchronization is a bounded recent snapshot, with local reindexing skipped for an unchanged snapshot. Gmail and Outlook index previews. Full email bodies, attachment retrieval and provider delta feeds remain pending. Google Drive synchronizes text files and Google Docs text exports. OneDrive synchronizes metadata and attempts text extraction for supported small files. Live Atlas and cloud OAuth behavior require service credentials for verification.

## Version history and recovery

| Version | Git reference | Status |
| --- | --- | --- |
| InsightAI v1 | `legacy/insightai-v1` and `v1.0-stable` at `ddf25e4` | Verified legacy baseline. All 120 backend tests passed with local MongoDB. |
| InsightAI v2 development | `feature/insightai-v2` | Hub workspace and connected-source development. |

Clone the repository if you are working from a ZIP download. Use separate worktrees to preserve any changes in your current checkout.

```powershell
git fetch origin --tags
git worktree add --detach ..\InsightAI-v1 v1.0-stable
git worktree add -b local/insightai-v2 ..\InsightAI-v2 origin/feature/insightai-v2
```

Hub collections are additive. Legacy authentication, dataset and conversation collections are still used. Stop the app and take a database backup before upgrading a working installation. The application does not perform a destructive migration on startup. Keep the environment configuration and encryption key backed up separately.

```powershell
mongodump --uri 'mongodb://127.0.0.1:27017/insightai' --archive='insightai-before-v2.archive' --gzip
```

To validate recovery, restore into a separate database before switching the legacy instance to it. Use a new database name and keep the running database intact.

```powershell
mongorestore --uri 'mongodb://127.0.0.1:27017' --archive='insightai-before-v2.archive' --gzip --nsFrom 'insightai.*' --nsTo 'insightai_v1_recovery.*'
```

Set `MONGODB_URI=mongodb://127.0.0.1:27017/insightai_v1_recovery` in the v1 worktree’s `backend/.env`. Run `npm.cmd run install:all` and `.\Start-InsightAI.ps1` there. Record any data added since the backup before moving users to a restored copy.

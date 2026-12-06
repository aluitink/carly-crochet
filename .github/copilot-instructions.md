# Copilot instructions

## Local development: SWA emulator + local storage

This project runs entirely against local emulators for development and testing. There is no real Azure account involved locally. The stack has four services, all started together by one script.

### One-command local stack

```powershell
npm run dev:local
```

This runs `scripts/dev.ps1`, which:

1. Builds the API (`npm run build` → typecheck, Vite build, and `scripts/build-api.mjs` bundling `api/src/index.ts` into `api-dist/index.cjs`).
2. Installs the API's runtime dependency into `api-dist` (`npm install --prefix api-dist --omit=dev`) and copies `api/local.settings.example.json` → `api-dist/local.settings.json`.
3. Starts **Azurite** (local Blob Storage) on `127.0.0.1:10000`, persisting data in the git-ignored `.azurite/` folder.
4. Starts **Azure Functions** (`func start`) from `api-dist` on `127.0.0.1:7071`.
5. Starts **Vite** on `127.0.0.1:5173`.
6. Starts the **SWA emulator** (`swa start`) on `127.0.0.1:4280`, proxying `/api/*` to Functions and emulating Static Web Apps authentication.

The script waits for each service to be ready before starting the next, and stops everything on Ctrl+C or if any service exits.

### Ports and URLs

| Service | Port | URL |
|---|---|---|
| SWA emulator (use this) | 4280 | `http://localhost:4280` |
| Admin editor | 4280 | `http://localhost:4280/admin` |
| Vite (frontend only) | 5173 | `http://127.0.0.1:5173` |
| Azure Functions (API) | 7071 | `http://127.0.0.1:7071/api` |
| Azurite (Blob Storage) | 10000 | `http://127.0.0.1:10000` |

**Always open `http://localhost:4280`, not the Vite port.** The SWA emulator is what combines the frontend, the API proxy, and the emulated authentication. Hitting Vite directly bypasses auth and the API proxy.

### Local authentication

The SWA emulator provides fake identities. To use the admin editor at `/admin`, sign in through the local flow and make sure the emulated identity includes the `editor` role. The API checks the `x-ms-client-principal` header (base64-encoded JSON with a `userRoles` array) for editor access. These are not real credentials and must never be exposed to the internet.

### Storage layout (Azurite)

All content lives in two Blob containers, created on demand:

- `cms-content` — JSON documents. Catalog items under `items/{slug}.json`, pages under `pages/{slug}.json`, posts under `posts/{slug}.json`, and the site theme at `settings/theme.json`. Each document stores `{ draft, published, publishedAt }`.
- `cms-media` — uploaded images, one blob per UUID.

The connection string is `UseDevelopmentStorage=true` (set in `api-dist/local.settings.json` from the example file). Data persists in `.azurite/` between runs; delete that folder to reset local storage.

### What to rebuild and restart

- **Frontend changes** (`src/`, `index.html`, `public/`): Vite hot-reloads automatically. No restart needed.
- **API or shared package changes** (`api/`, `packages/`): rebuild and restart Functions. The simplest path is to stop the stack (Ctrl+C) and run `npm run dev:local` again, which rebuilds the API.

### Manual setup (separate terminals)

If you need to run services independently, from the project root:

```powershell
# 1. Local Blob Storage
npx azurite --silent --disableTelemetry --location .azurite

# 2. Build the API and start Azure Functions
npm run build
npm install --prefix api-dist --omit=dev
Copy-Item api\local.settings.example.json api-dist\local.settings.json
Set-Location api-dist
func start

# 3. Frontend
npm run dev -- --port 5173 --strictPort

# 4. SWA emulator (combine frontend, API, and local auth)
swa start http://127.0.0.1:5173 --api-location http://127.0.0.1:7071 --swa-config-location public
```

### Testing

`npm test` (Vitest) starts its own isolated Azurite instance on a random port in a temp directory — it does not use the `.azurite/` folder or the running dev stack. Integration tests in `tests/catalog.integration.test.ts` invoke the API handlers directly against that isolated storage.

### Prerequisites

- Node.js 22.x (the SWA emulator requires Node 22; `dev.ps1` warns and prompts if a different major version is detected — run `nvm use 22`).
- Azure Functions Core Tools v4 (`func`).
- Azure Static Web Apps CLI (`swa`).

Install both CLIs if missing: `npm i -g azure-functions-core-tools@4 @azure/static-web-apps-cli`.

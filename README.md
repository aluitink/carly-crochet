# Catalog CMS starter

A small headless CMS and sample catalog for Azure Static Web Apps. Editors manage catalog items, pages, and blog posts as drafts, upload images, and publish content; the public storefront only reads published content. The sample contact address is a placeholder.

## Structure

- `packages/cms-core`: storage-independent draft and publishing operations.
- `packages/cms-azure-storage`: Blob Storage adapter.
- `packages/catalog-model`: sample site's catalog schema.
- `packages/cms-client`: API calls used by this sample site.
- `api`: managed Azure Functions endpoints.
- `src`: sample storefront and editor. Customize `src/storefront.tsx`, `src/style.css`, and the contact address in the storefront.

These are source-level modules in one repository, not published packages or a generator yet. The core is generic over the schema, but the sample API, editor, and client currently use the catalog schema. Adding different content types requires code changes. The HTTP API is the integration boundary for other storefronts.

## Prerequisites

- Node.js 22.12 or later within the 22.x release line.
- Azure Functions Core Tools v4 (`func`).
- Azure Static Web Apps CLI (`swa`).

Install dependencies and verify:

```powershell
npm ci
npm test
npm run build
```

Tests start an isolated Azurite instance automatically. For interactive development, use the one-command script:

```powershell
npm run dev:local
```

This builds the API, starts all four services (Azurite, Azure Functions, Vite, and SWA emulator), and waits for them to be ready. Press Ctrl+C to stop everything.

<details>
<summary>Manual setup (if you prefer separate terminals)</summary>

Run the following in separate PowerShell terminals from the project root:

```powershell
# 1. Local Blob Storage (data persists in the ignored .azurite folder)
npx azurite --silent --disableTelemetry --location .azurite
```

```powershell
# 2. Build the API and start Azure Functions
npm run build
npm install --prefix api-dist --omit=dev
Copy-Item api\local.settings.example.json api-dist\local.settings.json
Set-Location api-dist
func start
```

```powershell
# 3. Start the frontend
npm run dev -- --port 5173 --strictPort
```

```powershell
# 4. Combine the frontend, API, and local authentication
swa start http://127.0.0.1:5173 --api-location http://127.0.0.1:7071 --swa-config-location public
```

</details>

Open `http://localhost:4280`, not the Vite port. Follow the local sign-in flow and include the `editor` role in the emulated identity to use `/admin`. Vite reloads frontend changes; rebuild and restart Functions after changing API or shared code. Local emulated identities are not real authentication and must never be exposed to the internet.

## Publishing

Create a catalog item, page, or blog post in the editor. Its slug is generated from the title until manually edited, and can be overridden before the first save; it cannot be changed afterward. Save a draft for later, or publish directly to save and publish the current content. Publishing copies the saved draft into the public snapshot; later edits are private until republished. If publishing fails after saving, the draft remains available to retry. Unpublishing removes the public snapshot but retains the draft. Deleting permanently removes both draft and public snapshot after confirmation; uploaded images are retained. The editor requires the current blob ETag to save, publish, unpublish, or delete, so concurrent changes return a conflict rather than silently overwriting one another. Reload and reconcile your draft after a conflict.

On mobile, use **Show saved items**, **Show saved pages**, or **Show saved posts** to open the corresponding list.

Pages have immutable slugs and are available at `/pages/{slug}` once published. Select **Include in menu** and set a menu order to add a page to the flat navigation; lower numbers appear first, with titles and slugs breaking ties. Menu changes take effect when the page is published. The homepage shows up to three collection items and three recent blog posts, with links to the full collection at `/collection` and blog at `/blog`. Collection items are ordered by when they were published; edits to an already published item do not change its position, but publishing it after unpublishing does. Older items without a recorded publication date appear last in slug order until republished. Published catalog items have individual pages at `/collection/{slug}`. Blog posts are listed newest post date first, and each published post is available at `/blog/{slug}`.

The **Appearance** tab in the editor lets editors choose a site-wide color palette. Saving applies the palette to the storefront immediately; the default is Sage. The homepage highlights the first published catalog item with an image, or shows a graphic when none is available. The homepage copy and layout are still defined in `src/storefront.tsx` and are not editable from the admin.

The shared image library opens in a scrollable dialog where editors can upload and select images for catalog items and post covers, or insert images with descriptions into page and post Markdown at the cursor. Add images to a catalog item one at a time and choose its primary image for the collection and homepage; all item images appear on its detail page. Removing the primary image selects the first remaining image. Save and publish to make image changes public. The library refreshes each time it opens. Visitors can click published images to view them larger and close the viewer with its button or Escape. Images are stored privately and served through the API. A public image is available only while referenced by published content; editors can preview uploaded images before publication. Uploads accept PNG, JPEG, or WebP signatures up to 10 MB. Unused uploads are not automatically deleted.

Published pages and posts are also available through `/api/content/pages` and `/api/content/posts`, with individual documents at `/api/content/{pages|posts}/{slug}`. Individual catalog items are available at `/api/catalog/{slug}`. Shared images use `/api/media/{id}`; existing catalog API paths remain unchanged.

## Deploy to Azure

1. Push the repository to GitHub. The included deployment workflow builds and deploys the frontend and API; the separate CI workflow runs tests.
2. Create an Azure Storage account and a Free-plan Static Web App. Disable public blob access. Storage is billed separately from Static Web Apps; configure a budget and appropriate blob backup/versioning.
3. Configure `CMS_STORAGE_CONNECTION_STRING` as a **backend application setting** on the Static Web App. Use the private storage account connection string, never a frontend variable or committed file. This starter uses a connection string; it does not yet implement managed identity.
4. Configure the GitHub Actions deployment token secret for the Static Web App. The deployment workflow builds the app and API, installs the API's runtime dependency, and deploys `dist` and `api-dist` with both builds skipped in the deployment action.
5. Invite trusted users through Static Web Apps role management with the `editor` role. Ordinary authenticated users do not have editor access. Verify sign-in, authorization, draft privacy, publishing, and image access in the deployed environment.

Static Web Apps application settings can also be present in preview environments. Do not deploy pull-request previews against the production storage account: use isolated storage/settings or disable preview deployments. Review storage access and cost before accepting real content.

## Current limits

This is a foundational slice, not a finished production CMS: there is no media cleanup, search, pagination, audit history, scheduled publishing, or customizable editor field registry. Listing reads each stored document, and public shared-image requests check published content for references; this is intended for small sites. Configure backup and recovery before using it for important content. Changes to content schemas may require data migrations.

The API trusts the Static Web Apps authentication gateway to supply `x-ms-client-principal`; do not expose the Functions host directly or trust that header from an untrusted proxy. Admin mutations require a custom request header as CSRF protection; do not enable permissive cross-origin API access. Markdown is rendered without raw HTML.

Editor API endpoints use `/api/editor/*`; `/admin` remains the editor page. Integrations using the former `/api/admin/*` paths must update their URLs.

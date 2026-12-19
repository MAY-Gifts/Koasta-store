# KOASTA Store

The official app marketplace for KOASTA Technologies.

## Architecture
- Cloudflare Pages + Pages Functions
- Cloudflare D1 catalogue database
- GitHub Releases for signed APK distribution
- No Supabase and no Cloudflare R2

The catalogue includes PrimeMeet and VineLink as web apps using their known production URLs. Android download links are intentionally absent until real signed APKs are published.

## Deploy
1. Import this repository into Cloudflare Pages.
2. Leave the build command blank; set build output directory to `public`.
3. Create a D1 database named `koasta-store-db`.
4. Replace the placeholder database ID in `wrangler.toml`.
5. Apply the migration: `npx wrangler d1 migrations apply koasta-store-db --remote`.
6. Ensure the Pages Functions D1 binding is named `DB` and points to this database.
7. Deploy and test `/api/health` and `/api/apps`.

## APK publishing
Publish signed APKs as assets in the corresponding app repository's GitHub Releases. Only expose verified `browser_download_url` values. Never commit signing keys or GitHub tokens. A future release-sync endpoint should run server-side with a GitHub token stored as a Pages secret.

Protect admin routes with Cloudflare Access. Validate approved repositories, release tags, APK asset type, file size and SHA-256 before publication.

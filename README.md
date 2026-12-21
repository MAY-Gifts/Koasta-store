# KOASTA Store

The official digital marketplace for applications and experiences created by KOASTA Technologies.

## Product experience
- **Storefront:** branded homepage, animated hero artwork, featured products, promotional banners and category discovery.
- **Apps:** searchable application catalogue with category filters and product summaries.
- **Games:** dedicated coming-soon destination.
- **My account:** account and personal-download-library entry point.
- **Admin console:** publishing workspace preview for products, banners, releases and store settings.

The current catalogue includes PrimeMeet and VineLink as web applications. Their existing production URLs are preserved.

## Architecture
- Cloudflare Pages for the website and Pages Functions.
- Cloudflare D1 for catalogue, accounts, roles, releases and download audit metadata.
- GitHub Releases as the initial binary distribution source; only verified release assets should be exposed.
- No Supabase and no Cloudflare R2.

## Implementation status
The public storefront, client-side routes, responsive layouts and admin/account interface previews are committed. A D1-backed customer registration/sign-in endpoint is integrated into `main`, including PBKDF2 password hashing, hashed session tokens, secure HttpOnly session cookies, CSRF verification for logout and authentication rate limiting. The D1 identity/security migration has been successfully applied to the remote database. Email verification and password recovery still require an email delivery provider. Server-side administrator authorization, product publishing, file uploads and protected downloads remain to be implemented.

Do not deploy a public admin publishing endpoint without authentication and role checks. Do not store passwords in plaintext, expose GitHub tokens in browser code, or commit application signing keys.

## Cloudflare Pages setup
1. Connect this repository to Cloudflare Pages.
2. Leave the build command blank and set the build output directory to `public`.
3. Create a D1 database named `koasta-store-db`.
4. Set the Pages Functions D1 binding name to `DB` and attach the database.
5. Confirm the configured D1 database ID and `DB` binding are also attached to the production Pages environment.
6. Apply the SQL migrations and deploy.
7. Verify `/api/health` and `/api/apps`.

## Planned secure backend
- Password-based accounts using PBKDF2-SHA-256 password hashing, secure HttpOnly session cookies, CSRF verification and authentication rate limits (implemented on the feature branch).
- Email verification and password recovery after an email delivery provider is configured.
- Server-side role checks for store administrators.
- Admin publishing workflow with draft, preview and publish states.
- Product media metadata and verified release asset references.
- Authenticated download endpoint with download audit events.
- GitHub Releases integration using a server-side token stored as a Pages secret.
- Later: release notifications, version history and update prompts.

## Release distribution
Publish signed application packages as assets in the corresponding app repository's GitHub Releases. Validate repository allowlists, release tags, asset names and types, file sizes and SHA-256 checksums before making downloads available. The public website must never contain GitHub credentials or private signing material.

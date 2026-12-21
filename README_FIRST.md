# KRIINOX Ready Starter

Starter storefront for digital products/services you are authorized to resell.

Includes a premium storefront, Cloudflare Pages Functions scaffolding, Supabase schema, and a server-side CSxStore API proxy placeholder. No secrets are included.

## Setup
1. Upload this folder's contents to a GitHub repository.
2. Create a Supabase project and run `supabase/schema.sql` in SQL Editor.
3. Connect the GitHub repository to Cloudflare Pages.
4. Add Cloudflare environment variables:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (secret; server-side only)
   - `CSX_API_BASE_URL` (official provider base URL)
   - `CSX_API_KEY` (secret; never put in browser code or GitHub)
5. Deploy.

## Important
This is a starter, not a finished production reseller system. The public product endpoint is intentionally a placeholder until the Supabase query is implemented. Admin authentication/authorization must be completed before enabling product writes. Order creation and payment verification are not enabled. Use only products/services you are authorized to distribute; do not sell unauthorized shared accounts or credentials.

Verify CSxStore's current documentation and exact response format before enabling the provider proxy.

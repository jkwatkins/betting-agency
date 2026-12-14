# Cloudflare deployment

The repository contains a Cloudflare Worker entry point, Wrangler configuration, and the static website in `public/`. GitHub Actions now validates the Worker and website bundle on every push and pull request. A separate deployment workflow publishes to the existing Worker after Cloudflare credentials are authorized.

## Existing Worker

- Worker name: `betting-agency-api`
- Wrangler config: `wrangler.jsonc`
- Entry point: `worker/index.js`
- Static website assets: `public/`
- Expected public address: `https://betting-agency-api.james-4232.workers.dev`

The Worker can serve the website without a FanDuel key. The optional feed remains disconnected until a free provider key is configured and a real request succeeds.

## Automated deployment

The workflow `.github/workflows/deploy-cloudflare.yml` deploys the Worker and website on pushes to `main`, and can also be run manually from GitHub Actions.

For the workflow to authenticate, the repository needs two GitHub Actions secrets:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token scoped to the correct account with permission to edit Workers.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID that owns the existing Worker.

These are account credentials and cannot be read or created through the repository connection. Do not paste the token into chat or commit it to the repository. Until both secrets exist, the deploy job safely skips rather than failing or deploying to an unknown account.

Once authorized, every push to `main` runs the app tests and deploys using the repository's `wrangler.jsonc` configuration. The quality workflow also runs `wrangler deploy --dry-run` so static assets and Worker configuration are validated before release.

## Optional FanDuel feed

Only if enabling the free third-party props feed, add `FANDUEL_API_KEY` as a Worker secret. Never add it to GitHub source code or browser JavaScript. No paid data plan is authorized.

## Storage status

Research and wager records currently use browser `localStorage`, not Cloudflare D1. They remain in the browser where they were entered and do not synchronize across devices. The `/health` response explicitly reports `database: not_configured` so it cannot be mistaken for a connected cloud database.

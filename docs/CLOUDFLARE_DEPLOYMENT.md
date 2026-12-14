# Cloudflare deployment

The app now includes a Cloudflare Workers entry point and static-asset configuration.

## Cloudflare Worker settings

- Existing Worker name: `betting-agency-api`
- Wrangler config: `wrangler.jsonc`
- Entry point: `worker/index.js`
- Static app assets: `public/`
- Public address: `https://betting-agency-api.james-4232.workers.dev`
- Required secret for the optional third-party props feed: `FANDUEL_API_KEY`

The app and API can deploy without a FanDuel API key. The feed remains clearly marked disconnected until a free key is added and a real props request succeeds. Do not put the key in GitHub source code or browser JavaScript.

## Connect GitHub to the existing Worker

Cloudflare's Workers Builds connection is an account authorization step and cannot be completed from this repository alone. In the Cloudflare dashboard, open Workers & Pages, select the existing `betting-agency-api` Worker, open Settings / Builds & deployments, and connect the GitHub repository `jkwatkins/betting-agency` on branch `main`.

Use the repository root as the build root. Set the deploy command to:

```sh
npm install && npx wrangler deploy
```

Cloudflare may ask you to authorize its GitHub App to access the repository. Approve access to this repository. Do not authorize unrelated repositories if the screen offers a repository selection.

After connecting, Cloudflare should deploy on each push to `main`. Verify the Worker at `/health` and load the root page. If the existing Worker name is already in use by a different project or its configuration differs, stop and inspect it before replacing it.

## Secrets

Only if enabling the free third-party feed, add `FANDUEL_API_KEY` as a Worker secret in the Cloudflare dashboard. Never add it to GitHub files, build logs, or chat. No paid data plan is authorized.

## Storage limitation

Research and wager records are currently stored in browser localStorage, not D1. They stay in that browser and are not synchronized across devices. D1 is not yet bound to this Worker.

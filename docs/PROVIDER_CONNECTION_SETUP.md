# Dual Sports Data Provider Connection

Betting Agency now has a server-side connection layer for SportsDataIO and Sportradar. This is integration scaffolding; no provider account, API key, paid plan, or live feed is included.

## Why server-side

Provider keys must never be placed in `index.html`, browser JavaScript, local storage, screenshots, or committed files. Configure them as environment secrets on the backend host.

## Provider credentials

- SportsDataIO: create or use a developer account and obtain an API key. Requests use the `Ocp-Apim-Subscription-Key` header.
- Sportradar: create or use a developer application and obtain an API key. Odds Comparison requests use the `x-api-key` header. Player props are served by the separate `oddscomparison-player-props` API package.

Check each account's plan and enabled products before choosing probe endpoints. A trial key may not include the NFL/NBA markets or player-prop feeds needed by the app.

## Server configuration

Copy `.env.example` into the deployment environment and set:

- `SPORTSDATAIO_API_KEY`
- `SPORTSDATAIO_PROBE_URL`
- `SPORTRADAR_API_KEY`
- `SPORTRADAR_PROBE_URL`

Probe URLs must use HTTPS and the official provider host. The example URLs are starting points only; replace them with endpoints enabled by the corresponding account and plan.

## API routes

- `GET /health`
- `GET /api/providers/status`
- `POST /api/providers/sportsdataio/probe`
- `POST /api/providers/sportradar/probe`

A successful probe confirms that the configured endpoint accepted the request. It does not by itself confirm complete NFL/NBA player-prop coverage, FanDuel availability, or production licensing.

## Next integration milestone

After both accounts and access tiers are confirmed, implement endpoint-specific event, market, player-stat, injury and schedule adapters. Normalize records with provider, book, event/player identifiers, market, line, odds, source timestamp and retrieval timestamp. Compare provider records only after entity and market matching; never treat missing coverage as zero or silently substitute consensus for FanDuel.

## Local checks

Run with Node.js 20 or newer:

```sh
npm test
npm start
```

Do not commit `.env` or real credentials.

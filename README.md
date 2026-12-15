# Betting Agency

A mobile-first sports research and wager-tracking workspace.

## Current status

The browser app supports manual research entry, a structured pick-review checklist, an approved-only parlay calculator, a wager tracker, a settled-win ledger, and JSON export. A server-side connector is now scaffolded for one source: FanDuel API, an independent third-party feed for NFL and NBA player props.

**ESPN schedules and live game scores are connected** through ESPN's public scoreboard feed for NFL and NBA. The game board refreshes about every 20 seconds and displays game status, score, quarter/period, and clock when ESPN supplies them. ESPN score data is separate from sportsbook odds and player props. The FanDuel API third-party props feed supports a public no-key sample of up to five real props (five-minute delay); a free API key unlocks the larger 25-credit/month board. The app does not place wagers. Research and wager records remain in browser localStorage on the device where entered.

## ESPN research connector

The selected-game research panel can request ESPN game summaries, league injury reports, exact-name player search, and athlete game logs. Player logs are attached only after a unique exact-name match; unresolved identities remain unknown. See [ESPN research connector details](docs/ESPN_RESEARCH.md). ESPN's public endpoints are unofficial and may change.

## Free data source

- Provider: FanDuel API at https://fanduelapi.com (not affiliated with FanDuel).
- Free plan currently advertises 25 credits/month, five-minute delayed data, and 20 requests/minute. Credit cost can vary by request and returned rows.
- No paid provider, subscription, or paid endpoint is used. ESPN scoreboard polling is used for game status and scores; the separate props feed is not automatically polled.
- See [free feed setup and limits](docs/FANDUEL_FREE_FEED.md).

## Cloudflare deployment

The repository includes a Cloudflare Workers entry point, Wrangler configuration, and static assets in `public/`. GitHub Actions validates the Worker and website bundle on every push. The automated deployment workflow publishes to the existing `betting-agency-api` Worker once the two Cloudflare credentials described in [Cloudflare deployment instructions](docs/CLOUDFLARE_DEPLOYMENT.md) are added as repository secrets. The site can deploy before the optional FanDuel key is configured.

## Run the app and API locally

Requires Node.js 20 or newer.

1. Copy .env.example to .env.
2. Create a free provider key at https://fanduelapi.com/sign-up.
3. Set FANDUEL_API_KEY in the private .env file. Never commit the real key.
4. Run npm start.
5. Open http://127.0.0.1:3000.

The ESPN schedule/scoreboard is available without a key. Without a key, the separate provider props feed can return only the public sample (up to five rows); a configured key is required for the larger board. The server serves the UI and keeps the key out of browser code.

## Project coordination

- [20-role agent charter](AGENTS.md)
- [Coordinated build plan](docs/BUILD_PLAN.md)

The Betting Hatter coordinates specialist workstreams; the role charter does not imply autonomous background agents are running.

## Product principles

- Show sources and timestamps for time-sensitive information.
- Never fabricate live odds, statistics, injuries, schedules, or research.
- Separate verified facts from analysis and unknowns.
- Require challenge and risk review before a pick is approved.
- Treat the product as research and tracking software, not a wagering execution service.
## Game detail research display

- Team form is based on ESPN team schedules; head-to-head results are limited to the historical games returned by those schedule feeds and are not labeled as an all-time franchise record.
- Injury entries are filtered to the two teams in the selected matchup. Returning/limited availability is shown before confirmed OUT entries.
- Weather is shown from the ESPN game summary when condition, temperature, wind, or precipitation fields are available; missing forecast fields remain explicitly unavailable.
- Sportsbook events are matched using both teams and a time-window check when the provider supplies a start time. If the provider omits a timestamp, a two-team exact matchup can still match. Props from other games are never substituted.

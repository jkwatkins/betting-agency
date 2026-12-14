# Sports Data Provider Decision — Free Tier Only

**Decision date:** 2026-12-13  
**Selected provider:** FanDuel API (fanduelapi.com), an independent third-party data service. It is not affiliated with or endorsed by FanDuel.

## User constraint

Only a genuinely free data source is authorized. No paid subscription, free trial that later bills, payment card, paid endpoint, or automatic upgrade is permitted. SportsDataIO and Sportradar were explicitly declined and removed from active configuration.

## Selected free source

The provider's current published free plan advertises:
- $0/month and no payment card.
- 25 credits per month.
- Five-minute delayed data.
- 20 requests per minute.
- FanDuel player props for NFL and NBA.
- REST API access.

The monthly allowance is 25 credits, not 100 requests. The provider's credit rules may charge more than one credit depending on endpoint and returned row count. Therefore, the app does not automatically poll. It uses a five-minute server cache and makes requests only after the user presses Fetch.

## Current implementation

- Server-side adapter in server/providers.mjs.
- Status endpoint: GET /api/status.
- Props endpoint: GET /api/fanduel/props?sport=nfl|nba&stat=optional&limit=100.
- API key is read server-side from FANDUEL_API_KEY; it is never returned to the browser.
- Data feed page in index.html.
- Setup instructions in docs/FANDUEL_FREE_FEED.md.
- Provider adapter tests in tests/providers.test.mjs.
- The Node server serves the app and API from one origin.

## Limitations

- No key has been supplied or configured yet; the provider is not connected until a real request succeeds.
- No live or delayed prop response has yet been fetched in this project.
- The free allowance is too small for frequent broad polling; use narrow filters and deliberate manual requests.
- This provider integration supplies FanDuel props only. It does not yet supply independent game logs, full injury reports, practice participation, depth charts, or matchup analytics.
- Provider claims and coverage should be validated with actual returned payloads and its current terms before relying on it.

## Sources

- https://fanduelapi.com/
- https://fanduelapi.com/questions
- https://fanduelapi.com/openapi.json

No other provider is currently approved. Revisit only if the user explicitly asks.

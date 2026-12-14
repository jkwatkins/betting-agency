# Sports Data Provider Shortlist — Initial Evaluation

**Research date:** 2026-12-13  
**Status:** Shortlist only. No vendor selected, no account created, no credentials obtained, and no integration is active.

## Product requirements

The first automated vertical slice should prioritize NFL and NBA player props, especially exact FanDuel lines and prices, with enough independent data to analyze role/opportunity, game logs, injuries, opponent context, and line movement. The system must preserve source and observation timestamps and must not treat a stale quote as current.

## Provider comparison

| Provider | Verified capabilities from public docs | Important limitations / questions | Initial role |
|---|---|---|---|
| SportsDataIO | NFL coverage documents player props and team props; prop odds from 20+ books with consensus and line movement. NFL injury/depth-chart feeds are listed at 5-minute intervals. Player game logs, final/live player stats, and live box-score feeds are documented. | Public pages do not provide a definitive price for our use case. Need written confirmation of FanDuel-specific book coverage, exact NBA prop coverage, historical prop depth, result grading rights, and display/cache licensing. | Strong candidate for the stats + injury + multi-book odds foundation. |
| Sportradar Odds Comparison | US player-prop product documents NFL, NBA, MLB, NHL and NCAA markets; explicit NFL rushing/receiving/passing props and NBA points/rebounds/assists/3PM/combos. Docs list FanDuel among available bookmakers; pregame props refresh about once per minute. | Separate stats/injury products and commercial pricing need evaluation. Coverage depends on configured books/competitions. Live props require a separate Live Odds product and are not guaranteed for every competition. | Strong candidate for a dedicated odds/props adapter and independent price cross-check. |
| FanDuel API (independent third-party service) | Vendor docs advertise FanDuel-only prop board, exact lines/prices, line movement, game logs, injury feed, and graded prop results. Public pricing page lists a free delayed tier and paid plans starting at $19/month. | It explicitly says it is not affiliated with FanDuel. Must verify contractual source/collection method, uptime, allowed display/redistribution, historical depth, support, and whether plan quotas suit a production service. Its docs state history is recent rather than multi-season. | Potential low-cost FanDuel-specific adapter or prototype, subject to diligence; not the sole truth source. |
| The Odds API | Public docs cover standard odds and a selection of additional US-sports markets; player props are retrieved event-by-event and the published market list is sport-specific. | Need to confirm current FanDuel player-prop availability for our target markets and request/credit economics. Its own docs say additional markets are limited to US sports and selected bookmakers. | Possible secondary odds comparison source if required markets/books are confirmed. |

## Evidence links

- SportsDataIO NFL coverage: https://sportsdata.io/developers/coverages/nfl
  - Player props and multi-book coverage: https://sportsdata.io/developers/coverages/nfl (Betting section)
  - Injury/depth chart feeds: same coverage page, Player Feeds section.
  - Player game logs and live/final stats: same coverage page, Player Stats section.
- Sportradar player props overview: https://developer.sportradar.com/odds/reference/oc-player-props-overview
- Sportradar player props FAQ (bookmaker list and refresh cadence): https://developer.sportradar.com/odds/reference/oc-player-props-faq
- Sportradar integration guide: https://developer.sportradar.com/odds/docs/oc-ig-retrieving-player-props
- FanDuel API independent service: https://fanduelapi.com/
- FanDuel API props-app guide and plan details: https://fanduelapi.com/build-a-player-props-app
- The Odds API market coverage: https://the-odds-api.com/sports-odds-data/betting-markets.html

## Preliminary recommendation

Do not commit to a single provider yet. Run a short procurement/technical proof against the same small NFL and NBA slate:

1. Ask SportsDataIO for a quote and confirm book-level FanDuel props, player-stat/injury endpoints, historical data, and display rights.
2. Ask Sportradar for OC US player-props access and pricing; verify actual FanDuel market coverage for both sports and whether stats/injury data can be licensed separately.
3. Test the FanDuel API free tier only for a non-production prototype after reviewing its collection provenance and terms; compare its returned lines with a second independent source.
4. Use The Odds API only if its actual book/market matrix covers the specific FanDuel props we need at acceptable credit cost.

The best architecture is provider adapters, not provider lock-in. Keep odds and performance evidence from separate sources where possible so the system can challenge a market rather than merely repeat it.

## Proof-of-concept acceptance checks

- Retrieve the same upcoming NFL and NBA event from schedule sources and match event/player identities.
- Retrieve FanDuel player props with exact market, line, American odds, status, and observed timestamp.
- Retrieve a second book or consensus quote for comparison without substituting it for FanDuel.
- Retrieve player game logs and current injury/availability status with source timestamps.
- Confirm line-movement history and provider freshness metadata.
- Confirm API terms allow the intended storage, caching, display, and derived analysis.
- Measure rate limits, response latency, missing-market behavior, and total monthly cost at expected polling frequency.
- Store sanitized response fixtures and add adapter contract tests before any live integration is enabled.

## Decision

**No provider selected.** Current evidence supports SportsDataIO and Sportradar as the main enterprise-grade candidates for evaluation, with the FanDuel-specific third-party service as a possible low-cost prototype and The Odds API as a conditional secondary option. Vendor pricing, coverage confirmation, licensing, and sample payload tests remain required before implementation.

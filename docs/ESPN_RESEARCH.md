# ESPN Research Connector

Betting Agency uses ESPN's public, undocumented JSON endpoints as an additional free research source. These endpoints are unofficial, may change without notice, and are not a guaranteed service or a licensed sportsbook feed.

## Connected inputs

- Game summary: `/apis/site/v2/sports/{sport}/{league}/summary?event={eventId}`
- League injury report: `/apis/site/v2/sports/{sport}/{league}/injuries`
- Player search: `/apis/search/v2?query={name}&type=player&limit=5`
- Player game log: `/apis/common/v3/sports/{sport}/{league}/athletes/{athleteId}/gamelog`

The Worker exposes these through `GET /api/research/game?sport=nfl|nba&event={espnEventId}`. When player names are supplied in `playerNames`, the Worker searches ESPN and only attaches a game log when exactly one normalized full-name match is found. Ambiguous and unmatched names remain unresolved; partial-name matches are not accepted. Explicit ESPN IDs can be passed in `players`.

The browser requests this context when a game is selected. It displays feed availability, injury entries it can safely identify, exact player-match status, source and observation timestamp. A feed response is not automatically a recommendation.

## Limits and safeguards

- ESPN public endpoints are unofficial; rate limits and response schemas can change.
- Responses are cached for five minutes to reduce repeat requests.
- At most eight player names or IDs are looked up per request.
- A player-name search is not enough to prove that a prop belongs to that player. Only the provider's player name and an exact ESPN match are shown; unresolved identities are not guessed.
- The player-prop source remains separate. ESPN does not provide the sportsbook's exact prop line or price.
- Current practice participation, market-specific usage and opponent-adjusted projections are not yet fully calculated by this connector.
- Missing, stale, ambiguous or failed data must remain visible as unknown.
- The application does not place wagers.

## References

- [ESPN public API endpoint reference](https://github.com/0xShakhawat/ESPN-API)
- [ESPN endpoint routing and gamelog reference](https://github.com/sejaldua/espn-api/blob/main/references/endpoints.md)

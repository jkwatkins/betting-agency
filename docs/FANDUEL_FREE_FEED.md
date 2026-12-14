# Free FanDuel data connector

Betting Agency now targets one provider only: FanDuel API (fanduelapi.com), an independent third-party service that is not affiliated with or endorsed by FanDuel.

## Free plan limits
- $0/month, no payment card.
- 25 credits per month (not 100).
- Five-minute data delay.
- 20 requests per minute.
- NFL and NBA player props.
- Credit cost can vary by endpoint and returned row count. The allowance is small, so the app makes no automatic requests and caches identical requests for five minutes.

The provider may offer paid upgrades, but Betting Agency does not use, enable, or subscribe to them.

## Public sample mode
- The provider exposes a no-key `get_sample_props` tool through its MCP server; it returns up to five real props, delayed five minutes. The REST endpoints still require a key.
- Betting Agency calls the provider's public MCP sample tool without sending or storing a key, and labels the result as sample data.
- The sample is not a complete game prop board and may not contain a selected matchup.

## Full free-plan setup
1. Create a free account at https://fanduelapi.com/sign-up.
2. Create an API key at https://fanduelapi.com/dashboard/keys.
3. Set FANDUEL_API_KEY in the server's environment (or copy .env.example to a private .env file).
4. Run npm start with Node.js 20 or newer.
5. Open the app served by your existing frontend host and use the Data feed page.

Never put the key in index.html or commit it to GitHub. The key is read only by the Node server.

## API
- GET /api/status reports whether a key is configured; it never returns the key.
- GET /api/fanduel/props?sport=nfl|nba&stat=optional&limit=100 returns read-only player props with five-minute server-side caching.

The larger feed remains disconnected until a free key is configured and a real request succeeds. Public sample mode can still return up to five delayed props. No auto-polling, wagering, paid data endpoint, or paid plan is implemented. Verify every displayed line and price in the FanDuel app before relying on it.

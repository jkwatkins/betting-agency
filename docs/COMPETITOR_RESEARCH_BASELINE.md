# Betting Agency competitor research baseline

Date checked: 2026-12-15. This is an initial public-feature scan, not a claim that every feature was independently tested inside a paid account. The five competitor-research roles should deepen and refresh it using primary product/help pages.

## Competitor patterns worth studying

- **Outlier**: its official Prop Finder documentation describes a filterable player-prop feed, sorting by last 5/10/20 games, head-to-head, season and previous-season results, plus sportsbook filters and opponent ranks. Its odds-comparison documentation explains comparing prices across books alongside the researched market. Sources:
  - https://help.outlier.bet/en/articles/6711738-research-player-propositions-with-outlier-s-prop-finder
  - https://help.outlier.bet/en/articles/6712719-comparing-odds-with-outlier
- **Props.Cash**: its official pricing page describes live prop tracking, leaderboards, play-by-play, progress bars, advanced filters, prop visualizations and correlated-prop research. Source:
  - https://props.cash/pricing
- **Action Network**: its official site describes odds comparison, betting calculators, weather trackers, injury reports, public betting data and expert analysis. Its app page describes real-time pregame/in-game odds, line alerts and a personalized tracking dashboard. Sources:
  - https://www.actionnetwork.com/
  - https://www.actionnetwork.com/app/
- **Pikkit**: the competitor research team should verify current sportsbook-sync, line-shopping and tracking behavior from Pikkit's own product pages before recommending implementation. Do not treat third-party comparison pages as primary evidence.
- **OddsJam / Unabated**: the competitor research team should verify current odds-screen, market-comparison, EV and line-history features from first-party product documentation before recommending implementation.

## Free-first opportunities for Betting Agency

1. Keep the automatic live/upcoming game board and game-specific prop discovery as the front door; never require manual player/market entry.
2. On each prop, show the exact line, sportsbook/source, observed timestamp, delay/freshness, and game match evidence.
3. Add last-5, last-10, last-20, season and head-to-head views only when the underlying player logs are actually available; show sample size and unknown states.
4. Add relevant matchup/usage/injury context beside the prop, with source and observed time. Missing evidence must remain unknown, not silently become a green signal.
5. Add live progress only when the underlying stat feed is verified, and distinguish live estimates from official final settlement.
6. Keep recommendation tracking separate from actual wagers, with user-confirmed versus independently verified settlement clearly labeled.
7. Make every paid-data-dependent feature optional; prefer free official sources and transparent limitations over hidden subscriptions or surprise charges.

## Product boundary

Betting Agency remains a research and tracking tool. It must not place wagers, claim guaranteed outcomes, copy competitor code/assets, bypass account restrictions, or imply a competitor feature is available on a free tier unless first-party evidence confirms it.

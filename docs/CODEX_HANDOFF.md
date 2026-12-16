# Codex Handoff — Betting Agency FanDuel-First Research

**Prepared:** 2026-12-16  
**Repository:** https://github.com/jkwatkins/betting-agency  
**Working branch:** `feature/exact-winter-village-home`  
**Current known HEAD:** `7f1c1927725c957cbe1e5bafdb176a41f14519f1`  
**Open PR:** https://github.com/jkwatkins/betting-agency/pull/21  
**Preview:** https://betting-agency-pr-21.james-4232.workers.dev

## Start here

1. Read `AGENTS.md`, this handoff, `README.md`, `docs/FANDUEL_FREE_FEED.md`, `docs/ESPN_RESEARCH.md`, and `docs/BUILD_PLAN.md`.
2. Inspect the current branch and working tree before editing. Preserve uncommitted local changes.
3. Review the latest commits and CI status. The most recent FanDuel-first changes have not yet been confirmed green in CI in this handoff; do not assume they pass.
4. Continue the work on the existing branch unless there is a concrete reason not to. Do not merge PR #21 or deploy production without the user's explicit approval.

## User's product requirement

The app must recommend the **best three research-backed props for each selected game**, not simply three convenient candidates. The user wants the analysis to resemble a coordinated team of 20 specialist sports-betting analysts. The repository's 20 specialist roles are documented in `AGENTS.md`; they are role definitions, not proof that 20 autonomous agents are running. Use Codex subagents in parallel when available and appropriate, with one coordinator, distinct non-overlapping assignments, shared findings, and a final synthesis. Do not invent agent activity or results.

### Absolute sportsbook-market rule

- A research projection or calculated threshold is **not** a sportsbook line.
- Never recommend a player/market/line unless that exact player, market, line, side, price, sportsbook, event, and retrieval time are present in a current provider response.
- The source currently documented in this repository is **FanDuel API at fanduelapi.com, an independent third-party feed, not affiliated with FanDuel**. Do not call it FanDuel's official API or claim direct confirmation from FanDuel itself.
- The no-key public sample is documented as up to five delayed props. It is not a complete board and cannot prove that a market is absent from FanDuel. Label coverage as partial/delayed and do not say “FanDuel doesn't offer this” merely because the sample omits it.
- If exact market/line/price cannot be verified, mark it unavailable / PASS / no verified pick. Never substitute a calculated threshold.
- Match props to the exact provider event ID whenever available. Do not use props from another event or a loose team-name match when an event ID exists.
- Check market state. Exclude closed, suspended, or otherwise unavailable markets.
- Display sportsbook, exact line, side, American odds, source, observed timestamp, delay/coverage caveat, and whether the quote is verified or stale.
- User preference for the target price band is **-120 through -150 inclusive**. Do not recommend worse than -150. Keep actual quoted prices distinct from projections.

### Research standard for each candidate

Build a documented evidence package, then rank the whole eligible board. Do not force three picks if fewer than three qualify. For each prop, examine what is actually available and relevant:

1. Exact player identity, team, opponent, event, market definition, line, side, price, and book/source.
2. Current injury/availability status, practice status where applicable, lineup role, minutes/snaps, starting status, workload and recent role changes.
3. Recent game logs with actual values, dates, opponents, and a clearly stated sample size; avoid treating a tiny sample as certainty.
4. Matchup-specific opponent defense and scheme/position context for the specific stat market.
5. Relevant head-to-head results where there is enough reliable data; state sample size and avoid overstating tiny samples.
6. Team pace, expected game script, team form, venue, and weather only when relevant to the sport/market.
7. Line/price movement and market context only if a real timestamped source is available.
8. Strongest reasons the pick could fail: minutes restriction, blowout risk, foul trouble, role uncertainty, opponent adjustment, variance, injury return, etc. These must be specific to the player and market—not generic filler.
9. Contrarian review: make the strongest evidence-based case against the pick.
10. Evidence quality, missing fields, stale data, and source limitations.

Every factual research item must retain provenance and an observed timestamp. Separate verified facts from estimates and analyst interpretation. If data is missing, say unknown; do not fill gaps with invented evidence.

### Ranking / three-pick output

- Evaluate every eligible prop returned for the selected game, not only the first few API rows.
- Rank by transparent, testable criteria: evidence completeness, role certainty, matchup relevance, sample reliability, projection-to-line margin, price, and counterargument severity.
- Avoid double-counting correlated evidence or using a hit-rate alone as the score.
- Select up to three highest-quality candidates. If only one or two pass, show one or two and explain why the rest were rejected.
- Show concise pick cards with OVER/UNDER, exact sportsbook line and price, source/time, strongest evidence, and “what could go wrong.”
- Provide a compact full-research view with last four/five actual game results and opponent labels, plus source references. Do not show raw JSON, object strings, unexplained numeric IDs, or unsupported headlines.
- Never promise a pick will hit or describe outcomes as certain. Do not manufacture probability percentages. The goal is disciplined evidence-based selection, not guarantees.

## Work already attempted in the remote branch

Recent changes in `public/games.js`:
- Game detail now requests the props feed and ESPN research together.
- It filters provider rows to the selected event ID when the provider supplies one; otherwise it uses the existing matchup matcher.
- If no props are returned for the exact event, it shows a no-verified-props state rather than inventing a research-only threshold.
- Candidate ranking now filters to qualifying open markets, applies the -120 to -150 preference, sorts, and limits output to three.
- Current source label says FanDuel, but verify that this is sufficiently precise and not misleading: the actual feed is a third-party source and UI must disclose that clearly.

Recent tests changed:
- `tests/browser/frontend.spec.js`: added a selected-game test that mocks a provider event and matching prop, and expects the exact provider line and FanDuel label.
- `tests/games-smoke.test.cjs`: updated old ESPN-only assumptions to expect a separate provider props request and the no-verified-props state where appropriate.
- Previous run exposed two stale tests that asserted the old ESPN-only flow. They were updated, but latest full CI/browser results are not yet verified here.

**Important audit request:** Inspect the actual current `public/games.js` and backend route implementation before trusting these changes. Verify the helper names and payload schema (`loadPropsForGame`, `matchPropToGame`, `renderProps`, `renderRecommendations`, `evaluateProp`, `pickPolicy`) and ensure they really exist and receive the expected shapes. Check whether the selected-game provider endpoint returns event identifiers and whether the UI truly distinguishes third-party delayed sample from a live complete FanDuel board. The frontend currently needs real end-to-end tests for both cases.

## Immediate next tasks

1. **Repository audit:** inspect current branch, PR diff, provider docs, backend route and all call sites. Confirm no accidental regression or dead code.
2. **Fix source semantics:** make the UI say “third-party FanDuel-market data feed” (or exact truthful provider wording), not imply official FanDuel confirmation. Show sample/delay/coverage state visibly.
3. **Provider event matching:** test exact event-ID matching, event mismatch, missing event ID fallback, wrong-game prop rejection, duplicate events, and stale event/prop timestamps.
4. **Market identity:** normalize stat names carefully but preserve the provider's original market label and line. Do not infer unsupported combo markets such as rebounds + assists unless the provider actually returns that exact market.
5. **Ranking engine:** replace simple hit-rate ranking with a documented evidence score and hard rejection rules. No forced three picks.
6. **Research completeness:** verify availability, player logs, minutes/role, opponent-specific defense, matchup history, and counterarguments. Add explicit unavailable states where sources don't return them.
7. **Tests:** unit tests for normalizers, market eligibility, odds bounds, event matching, ranking and rejection reasons; browser tests for real UI states. Run all app/provider and browser QA workflows.
8. **Preview validation:** deploy only the isolated PR preview through existing CI. Check the actual preview and report exact CI status. No production deploy or merge without explicit approval.

## User preferences / project constraints

- Work on the existing Betting Agency project and existing branch/PR unless needed.
- Preserve the current royal-purple-and-gold visual identity and compact mobile-first layout.
- User prefers player props and direct OVER/UNDER picks; does not want generic percentage/probability framing.
- Research and evidence first; no picks just to fill a quota.
- No paid APIs, paid add-ons, or new agents without explicit permission. Prefer existing free sources and clearly document limits.
- Do not place bets or connect to a wagering execution flow.
- Keep Prop History and previous product behavior intact.
- Never merge or deploy production without explicit user approval.
- Be direct about blockers and what was actually tested. Never claim a screenshot, agent run, sportsbook verification, or passing test that was not observed.

## Local developer start

From the repository root, inspect `package.json` scripts and follow `README.md`. The README currently specifies Node.js 20+, `cp .env.example .env`, optional `FANDUEL_API_KEY` in the private `.env`, `npm start`, then `http://127.0.0.1:3000`. Never commit real keys or paste them into chat.

## First Codex prompt

“Read AGENTS.md and docs/CODEX_HANDOFF.md fully. Inspect the current branch and working tree, then audit the FanDuel-first selected-game props flow end to end. Use existing specialist roles and parallel Codex subagents where available, with me (the main Codex session) coordinating. First report concrete findings and test status; then fix the highest-priority issues, add regression tests, and validate the isolated preview. Do not merge or deploy production.”

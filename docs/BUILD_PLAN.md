# Betting Agency — Coordinated Build Plan

## Current baseline
- Repository: https://github.com/jkwatkins/betting-agency
- Branch: main
- Existing app: single-file responsive static MVP in `index.html`.
- Existing workflows: manual research entry, review checklist, approved-only parlay builder, manual wager tracker, win ledger, JSON export, and a planned specialist-role room.
- Current limits: browser localStorage only; no live feeds, authentication, backend, cloud database, or autonomous agents.

## Workstreams and deliverables

| Workstream | Lead role(s) | First deliverable | Acceptance check |
|---|---|---|---|
| Product and roadmap | Product Architect, Betting Hatter | Product requirements and prioritized backlog | Each feature has user value, scope, dependencies, and status |
| UI and mobile | Frontend Engineer, QA & Accessibility | Mobile-first page/component plan | Core screens usable at phone width and keyboard accessible |
| Data foundation | Data Engineer, Sports Data Researcher | Source registry and normalized data model | Every data field has source, timestamp, and freshness rule |
| Market verification | Odds & Market Researcher, Line & Odds Auditor | Market/odds verification specification | Exact book, market, line, price, and observed time recorded |
| Analysis workflow | Matchup, Usage, Injury, Form, Trends Analysts | Evidence template for each pick | Findings distinguish fact, analysis, and unknown |
| Challenge and risk | Risk & Correlation, Contrarian Reviewer | Mandatory challenge checklist | Correlation and strongest opposing case are documented |
| Trust and protection | Responsible Betting & Compliance, Security & Privacy | Risk register and privacy/security requirements | No secrets in client code; clear non-guarantee disclosures |
| Quality and operations | QA, Performance Engineer, Head Analyst | Test plan and release checklist | Critical workflows tested; limitations documented |
| Measurement | Performance Auditor / Head Analyst | Settled-pick and method-review specification | Results only count after settlement is recorded and auditable |

## Priority sequence

### P0 — Stabilize the MVP
- Verify all existing controls and calculations.
- Validate inputs and handle empty/error states.
- Improve phone layout and accessibility.
- Document local-only storage and export/import limitations.
- Add a clear audit trail for review and settlement changes.

### P1 — Make research trustworthy
- Define source registry, timestamps, freshness rules, and source-quality labels.
- Design provider adapters without hardcoding or fabricating feed data.
- Define a consistent pick/evidence schema.
- Add independent contrarian and correlation review before approval.

### P2 — Prepare a secure connected product
- Choose data providers only after checking coverage, licensing, terms, and cost.
- Design backend, authentication, database, and secret management.
- Add tests and monitoring before enabling public user accounts.
- Keep any live data clearly separated from manually entered research.

### P3 — Release and operate
- Configure a deployment pipeline and verify the public URL.
- Run mobile and desktop acceptance checks.
- Establish backup, incident, and change-management procedures.
- Publish a release note that accurately describes supported features.

## Decision log
- The product is a research and tracking tool, not a wagering execution service.
- The current MVP must not display fabricated live data.
- The Betting Hatter coordinates all 20 specialist workstreams and records conflicts and unresolved questions.
- The existing specialist research checks remain part of the approval process.

## Status vocabulary
- **Not started** — no work performed.
- **In progress** — implementation or research underway.
- **Blocked** — requires a dependency, permission, or decision.
- **Needs verification** — implementation exists but has not passed its acceptance check.
- **Done** — acceptance check passed and evidence is recorded.


## Live-pick quality incident — 2026-12-13

A review was recorded for the Christian McCaffrey over 3.5 receptions pick after the user reported that he had three catches and was unlikely to catch another. The user subsequently confirmed that the pick did not hit. The first recommendation is recorded as a loss (0–1); no automated sportsbook settlement verification is available.

The review is documented in [PICK_REVIEW_CHRISTIAN_MCCAFFREY_2026-12-13.md](PICK_REVIEW_CHRISTIAN_MCCAFFREY_2026-12-13.md). It adds stricter opportunity-volume, game-state, timestamp, contrarian-review, and settlement requirements. The current static MVP has no live feed and cannot independently validate in-game statistics.


## Implementation update — 2026-12-13

- **In progress / needs browser verification:** The research form now captures pregame vs live status, sportsbook, odds/price, evidence-check timestamp, current opportunity volume, and current result/stat.
- **In progress / needs browser verification:** Pick approval now requires six checks, including a current opportunity-volume review and timestamp/market-record check.
- **Implemented in UI / needs browser verification:** The Agent Room now lists all 20 specialist workstreams defined in `AGENTS.md`.
- **Verified in repository:** The updated `index.html` was read back from the default branch and contains all six evidence fields and all 20 role entries.
- **Not yet verified:** Browser interaction, persistence across reloads, mobile behavior, and calculation regression tests. Do not call these features fully tested until those checks pass.
- **Corrected:** The review-start toast now says six checks, matching the actual approval gate.
- **Passed static check:** The current inline JavaScript parses successfully; a source-level check confirms all six review checks are present and the approval gate requires every check.
- **Performance record:** First recommendation (Christian McCaffrey over 3.5 receptions) confirmed by user as a loss. Running record: 0–1. This must remain visible in future performance reviews; do not erase or reclassify it.


## Implementation update — research protocol — 2026-12-13

- Added `docs/PREGAME_RESEARCH_PROTOCOL.md` as the required research and approval standard for all future betting cards.
- The protocol requires event/time validation, venue weather, official availability/inactives, matchup and player opportunity review, exact sportsbook line/price/timestamp, independent challenge, parlay-correlation review, and a no-bet option when a third leg is weak.
- It requires card-style presentation with individual leg cards, clear risk/counterargument, and verified-price status.
- It distinguishes research recommendations from user-approved tracked picks and actual wagers; no recommendation is counted before approval and exact market/price capture.
- This is a documentation/process change only. It does not create autonomous background agents or connect live sportsbook feeds.


## Implementation update — research protocol — 2026-12-13

- Added `docs/PREGAME_RESEARCH_PROTOCOL.md` as the required research and approval standard for all future betting cards.
- The protocol requires event/time validation, venue weather, official availability/inactives, matchup and player opportunity review, exact sportsbook line/price/timestamp, independent challenge, parlay-correlation review, and a no-bet option when a third leg is weak.
- It requires card-style presentation with individual leg cards, clear risk/counterargument, and verified-price status.
- It distinguishes research recommendations from user-approved tracked picks and actual wagers; no recommendation is counted before approval and exact market/price capture.
- This is a documentation/process change only. It does not create autonomous background agents or connect live sportsbook feeds.


## Implementation update — backup restore — 2026-12-13

- Added a **Restore backup** control beside full JSON export in the app footer.
- Restore accepts a JSON backup only when both `research` and `wagers` are arrays, asks for explicit confirmation before replacing current browser data, clears the unsaved parlay slip, saves the restored records, and rerenders the app.
- Passed inline JavaScript syntax parsing after the change.
- **Needs browser verification:** valid restore, malformed JSON rejection, cancel behavior, and persistence after reload have not yet been exercised in a real browser.


## Implementation update — recommendation record and audit trail — 2026-12-13

- Added a dedicated **Recommendation record** view, separate from the 100-win wager ledger.
- The recommendation tracker reports wins, losses, pushes, and pending picks. A recommendation is added only when a research item passes the approval gate; the user confirms its final result separately from any wager they may have placed.
- Seeded the previously user-confirmed Christian McCaffrey over 3.5 receptions loss as the historical starting result, preserving the existing 0–1 recommendation record. It is labeled historical, with sportsbook and price marked unrecorded rather than fabricated.
- Added a local audit trail for research creation/review/approval/rejection, recommendation creation/settlement, wager draft creation, wager placement, and wager settlement.
- Audit history is included in the full JSON backup because it is stored with browser data.
- **Static validation passed:** inline JavaScript parses; source checks confirm the new navigation/section, distinct recommendation counters, historical loss seed, approval-to-pending flow, user-confirmed settlement controls, and audit logging paths.
- **Needs browser verification:** localStorage migration/seed persistence, approval and settlement interactions, backup/restore round-trip, and mobile layout have not yet been exercised in a real browser.

- **Compatibility fix:** JSON restore now accepts older backups that predate the recommendation/audit fields. It initializes those fields safely, carries forward the known historical 0–1 recommendation result when absent, and records the restore event in the audit trail.
- **Static re-check after compatibility fix:** inline JavaScript parses successfully; the recommendation view, separate result counters, approval-to-pending path, result confirmation, audit events, export inclusion, and old-backup migration anchors are present.
- **Browser QA remains open:** this GitHub-hosted static page has not been exercised in a real browser session here. No claim of end-to-end or mobile interaction testing is made.


## Implementation update — automated smoke tests — 2026-12-13

- Added `tests/app-smoke.test.cjs` using Node's built-in test runner and a lightweight DOM/localStorage harness; no third-party test dependency is required.
- Added `.github/workflows/quality.yml` to run the smoke tests on pushes and pull requests to `main`.
- Test cases cover the historical 0–1 recommendation seed, approval creating a separate pending recommendation, user-confirmed recommendation settlement/audit, and migration of a pre-feature backup.
- The test and workflow files were read back from GitHub after commit.
- **Execution status:** GitHub Actions had not returned a run for the workflow-triggering commit at the time of this update. The tests are committed but are not yet reported as passing. Browser/mobile acceptance testing remains outstanding.


## Implementation update — automated research engine foundation — 2026-12-13

- Added [AUTOMATED_RESEARCH_ENGINE.md](AUTOMATED_RESEARCH_ENGINE.md) as the provider-neutral architecture for the automated research workflow.
- Defined the end-to-end pipeline from event/market discovery through evidence collection, provenance, freshness gates, candidate analysis, independent challenge, card assembly, and user approval.
- Defined normalized contracts for events, market quotes, player/team evidence, availability, research findings, and candidate decisions.
- Documented backend-only secret handling, provider evaluation criteria, stale/missing-data behavior, and staged delivery milestones.
- **Status:** architecture foundation committed; no provider has been selected and no live feed/backend integration is claimed.
- **CI passed:** GitHub Actions run `49193440244` completed successfully for commit `fa472884fb49679f76ade7deb689257a7b41fbc7`; all three smoke tests passed. This verifies the Node smoke-test harness, not browser/mobile end-to-end behavior.


## Provider evaluation update — 2026-12-13

- Added [SPORTS_DATA_PROVIDER_SHORTLIST.md](SPORTS_DATA_PROVIDER_SHORTLIST.md) after reviewing public documentation for SportsDataIO, Sportradar Odds Comparison, FanDuel API (an independent third-party service), and The Odds API.
- Initial shortlist: SportsDataIO and Sportradar for primary evaluation; FanDuel API as a possible limited prototype pending provenance/terms review; The Odds API as a conditional secondary odds source.
- No vendor selected. Pricing, book-level FanDuel market coverage, licensing/display rights, historical depth, quotas, and sample payloads must be confirmed before committing.
- No credentials or live data connections have been added.


## Free provider decision — 2026-12-13

- Selected one provider for the first integration: FanDuel API (independent third-party service, not affiliated with FanDuel).
- The only intended tier is its published free plan: 25 credits/month, five-minute delay, 20 requests/minute. Credit consumption varies by endpoint/rows, so no automatic polling is allowed.
- SportsDataIO and Sportradar were declined and removed from the active provider configuration. No paid plan, subscription, or payment details are authorized.
- **Implemented in repository:** server-side provider adapter, status endpoint, NFL/NBA props endpoint, five-minute response cache, Data feed screen, private environment-variable placeholder, and setup documentation.
- **Not connected yet:** user must create the free account and add the key to the server environment. No live props have been fetched or validated in this project session.
- **Needs verification:** run the Node server, run the test suite, configure the key, then make one controlled test request and inspect the returned data and credit usage.

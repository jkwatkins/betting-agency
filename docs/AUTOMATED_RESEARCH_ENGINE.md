# Automated Research Engine — Architecture & Delivery Plan

## Product outcome

The user should receive a finished, evidence-backed betting card rather than being asked to collect statistics and interpret them manually. The engine will gather available information, validate freshness and coverage, compare candidate markets with player/team evidence, challenge each candidate, and present a card with clear risks and a no-bet option.

The system is decision support only. It must never place wagers or imply that a recommendation is guaranteed.

## Current implementation boundary

The current product is a browser-local static MVP. It has no live sports-data provider, odds feed, server, database, authentication, or background job runner. This document defines the next architecture; it does not claim those integrations already exist.

## Research pipeline

1. **Slate discovery** — retrieve scheduled events for the selected sport and date; normalize event IDs, participants, venue, start time, and event status.
2. **Market discovery** — retrieve supported player/team markets and book-specific prices. Preserve the provider's original market identifier and exact line/price.
3. **Evidence collection** — gather player/team game logs, usage/opportunity metrics, matchup context, official availability reports, relevant news, and venue weather where applicable.
4. **Normalization and provenance** — convert provider payloads into stable internal records while retaining provider, source URL/ID, observed-at time, event time, and raw reference.
5. **Freshness and completeness gate** — reject stale, missing, mismatched-event, or incomplete inputs for the affected analysis. Show what could not be verified.
6. **Candidate analysis** — compare the exact market line against relevant season and recent samples, role/opportunity, opponent context, and meaningful splits. Do not treat a small sample as proof.
7. **Independent challenge** — run contrarian, correlation, injury/availability, and line/price checks. Record disagreements and invalidation conditions.
8. **Card assembly** — rank only candidates that clear required evidence gates; show each leg as a separate card with its source status, supporting case, strongest risk, exact line, book, price, and timestamp.
9. **User approval and tracking** — only after user approval and exact market capture does a recommendation enter the official recommendation record. Wagers remain separately tracked.

## Normalized data contracts

All time values are ISO-8601 UTC strings. Every provider-derived record must include provenance.

### Provider source
- `provider`: stable provider key
- `source_type`: schedule | odds | stats | injuries | news | weather
- `source_record_id`: provider's record identifier
- `source_url`: direct source URL when available
- `observed_at`: when our system retrieved the record
- `published_at`: provider publication time, nullable
- `event_id`: normalized event key, nullable for general context
- `raw_payload_ref`: secure server-side pointer; never expose secrets or large raw payloads in the browser

### Event
- `event_id`, `sport`, `league`, `season`
- `home_team_id`, `away_team_id`
- `venue_id`, `venue_name`, `start_time`
- `status`: scheduled | live | delayed | postponed | completed | cancelled

### Market quote
- `quote_id`, `event_id`, `participant_id`
- `market_key`, `market_label`, `selection`
- `line`, `odds_american`, `odds_decimal`
- `sportsbook`, `quote_status`, `observed_at`
- `provider`, `source_record_id`

A quote is never considered verified for a user's bet slip unless the sportsbook, market, line, selection, price, and observation time match the user's actual available offer.

### Player/team evidence
- `entity_id`, `event_id`, `metric_key`, `metric_value`
- `sample_start`, `sample_end`, `sample_size`
- `provider`, `source_record_id`, `observed_at`
- `definition`: provider's metric definition or a documented internal definition

### Availability item
- `entity_id`, `event_id`, `status`, `detail`
- `reporting_source`, `published_at`, `observed_at`
- `confidence_label`: official | reported | unconfirmed

### Research finding
- `candidate_id`, `finding_key`, `finding_type`
- `statement`, `evidence_refs[]`, `observed_at`
- `classification`: verified_fact | analysis | estimate | unknown
- `impact`: supports | opposes | neutral | invalidates

### Candidate decision
- `candidate_id`, `event_id`, `market_quote_id`
- `supporting_findings[]`, `counterarguments[]`
- `correlation_group_keys[]`, `missing_inputs[]`
- `decision`: candidate | pass | needs_review
- `decision_reason`, `created_at`

The schema must preserve missing values as missing. Never fill unavailable statistics, injury statuses, or prices with fabricated defaults.

## Provider integration strategy

Use provider adapters behind server-side interfaces. The browser must never contain provider API secrets. Each adapter must document:
- sport/league and market/stat coverage;
- update frequency and historical depth;
- book coverage and quote granularity;
- licensing, display, caching, and redistribution terms;
- rate limits, outages, and pricing;
- source timestamps and data definitions.

Do not select a provider solely because it has a convenient API. Compare coverage, terms, cost, freshness, and reliability before committing. Prefer independent sources for high-impact facts where practical. Official league/team injury reports remain the primary source for availability status; third-party aggregators can supplement but not silently replace them.

## Failure and freshness rules

- A failed provider request is an explicit unavailable state, not an empty/zero statistic.
- A delayed or stale quote cannot be labelled current.
- A player/team/event identity mismatch blocks that evidence from being attached.
- Every displayed time-sensitive claim shows its source and observed/published time.
- If a required input is missing, downgrade the candidate or pass; do not silently infer it.
- Record provider errors and request IDs server-side without exposing credentials.

Sport-specific freshness windows will be configured only after provider capabilities are known. The system must not invent one universal timeout for schedules, odds, injuries, stats, and weather.

## Security and operations

- Backend-only provider credentials, stored in managed secrets.
- Authenticated server endpoints with per-user authorization and rate limiting.
- Provider response validation and schema versioning.
- Cache only within provider licensing terms; label cached data and its age.
- Audit source retrieval, normalization failures, candidate decisions, user approvals, and settlement changes.
- Keep user identity and private account information out of public logs and source payloads.
- Add contract tests for each provider adapter using sanitized fixtures.

## Delivery sequence

### R1 — Provider and coverage decision
Create a provider comparison using current terms, cost, sport/league coverage, player props, historical stats, injury/news support, and book coverage. No provider is chosen until this comparison is complete.

### R2 — Backend foundation
Add a server-side API, database schema/migrations, authentication/authorization, secret management, and audit logging. Keep the current static MVP usable while the backend is introduced.

### R3 — First vertical slice
Choose one sport and one initial market family. Implement schedule discovery, player/team evidence, and book quote ingestion through adapters. Add fixture-based contract tests and freshness checks.

### R4 — Research orchestration
Build candidate generation, evidence packaging, contrarian review, correlation checks, and card rendering. Clearly label any step still requiring human review.

### R5 — Expand and harden
Add additional sports/markets only after the first vertical slice passes data-quality and mobile acceptance tests. Add monitoring, provider outage handling, backups, and operational runbooks.

## Acceptance criteria for an automated card

A card is not ready to be called automated until it can:
- discover the correct upcoming event and eligible markets;
- attach current, source-attributed stats and availability evidence;
- verify the exact book/market/line/price and timestamp;
- explain its case and strongest counterargument with linked evidence;
- identify missing or stale inputs and refuse to hide them;
- check correlation across legs and allow a no-bet result;
- save the user's approval separately from actual wagers;
- pass adapter, pipeline, persistence, and mobile acceptance tests.

## Open engineering decisions

1. Initial sport and market family for the first vertical slice.
2. Provider shortlist after coverage/terms/cost comparison.
3. Backend hosting and database choice.
4. Authentication method and account/data retention policy.
5. Whether research runs on demand only initially or later gains scheduled refreshes.

These decisions are intentionally open until evidence is gathered.
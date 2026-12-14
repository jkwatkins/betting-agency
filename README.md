# Betting Agency

A mobile-first sports research and wager-tracking workspace.

## Current status

The repository contains a static browser-based MVP. It supports manual research entry, a structured pick-review checklist, an approved-only parlay calculator, a wager tracker, a settled-win ledger, and JSON export.

**Important:** Live sportsbook data is not connected. The app does not place wagers. Data is currently stored in the browser on the device where it was entered; it is not yet synced to a server or account.

## Project coordination

- [20-role agent charter](AGENTS.md)
- [Coordinated build plan](docs/BUILD_PLAN.md)

The Betting Hatter is the coordinating role for specialist workstreams. The role charter describes the intended team structure; it does not imply that autonomous background agents are currently running.

## Run the MVP

Open `index.html` in a modern browser or deploy the static files with a static-site host. Browser storage is local to that browser/device. Export JSON regularly if you need a backup.

## Product principles

- Show sources and timestamps for time-sensitive information.
- Never fabricate live odds, statistics, injuries, or research.
- Separate verified facts from analysis and unknowns.
- Require challenge and risk review before a pick is approved.
- Treat the product as research and tracking software, not a wagering execution service.

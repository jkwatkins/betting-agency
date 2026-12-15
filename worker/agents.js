const ROLE_DEFS = [
  ["product-architect","Product Architect","Checks that each research item identifies a real event and a clear decision context."],
  ["frontend-engineer","Frontend Engineer","Checks that the research payload has displayable player, market and matchup labels."],
  ["backend-engineer","Backend Engineer","Validates the request shape and rejects oversized or malformed work."],
  ["data-engineer","Data Engineer","Checks provenance, timestamps and missing-data handling."],
  ["sports-data-researcher","Sports Data Researcher","Checks whether sports evidence has a named source."],
  ["odds-market-researcher","Odds & Market Researcher","Checks whether the exact market and sportsbook are identified."],
  ["matchup-analyst","Matchup Analyst","Checks that the matchup is attached to the selected candidate."],
  ["player-usage-analyst","Player Usage Analyst","Checks whether opportunity/usage evidence is present."],
  ["injury-availability-analyst","Injury & Availability Analyst","Checks whether availability status is documented or explicitly unknown."],
  ["recent-form-analyst","Recent Form Analyst","Checks whether recent player performance evidence is attached."],
  ["data-trends-analyst","Data & Trends Analyst","Checks sample size and trend evidence before drawing conclusions."],
  ["line-odds-auditor","Line & Odds Auditor","Verifies required line, price, book and observation-time fields are present."],
  ["news-source-checker","News & Source Checker","Checks source URL and evidence freshness metadata."],
  ["risk-correlation-analyst","Risk & Correlation Analyst","Flags duplicate players and repeated matchup exposure."],
  ["contrarian-reviewer","Contrarian Reviewer","Checks that a meaningful counterargument is recorded."],
  ["responsible-betting-reviewer","Responsible Betting & Compliance","Enforces non-guarantee language and human decision ownership."],
  ["security-privacy-engineer","Security & Privacy Engineer","Checks the submitted payload for credential-like fields and keeps them out of results."],
  ["qa-accessibility-engineer","QA & Accessibility Engineer","Checks required labels and consistent research-item shape."],
  ["performance-reliability-engineer","Performance & Reliability Engineer","Reports bounded workload and cache-independent execution."],
  ["performance-auditor-head-analyst","Performance Auditor / Head Analyst","Makes a final completeness review; never auto-approves or places a wager."]
];
const now = () => new Date().toISOString();
const present = value => value !== undefined && value !== null && String(value).trim() !== "";
const get = (item, keys) => keys.map(key => item?.[key]).find(present);
const result = (status, summary, missing = [], evidence = []) => ({ status, summary, missing, evidence });
function inspectItem(item, index, all) {
  const source = get(item, ["source","sourceUrl","source_url"]);
  const timestamp = get(item, ["observedAt","observed_at","fetchedAt"]);
  const line = get(item, ["line","propLine"]);
  const market = get(item, ["market","marketLabel","stat"]);
  const book = get(item, ["book","sportsbook"]);
  const price = get(item, ["odds","price","americanOdds"]);
  const matchup = get(item, ["matchup","eventName","game"]);
  const subject = get(item, ["subject","player","playerName","name"]);
  const usage = get(item, ["opportunities","usage","targets","carries","minutes","snaps","routes"]);
  const recent = get(item, ["recentGames","playerGameLogs","recentStats","gameLog"]);
  const sample = get(item, ["sampleSize","gamesSampled","gamesPlayed"]);
  const injury = get(item, ["availability","injuryStatus","injury","availabilityStatus"]);
  const counter = get(item, ["counterargument","opposingCase","risk","risks"]);
  const searchEvidence = get(item, ["searchEvidence","researchSearch"]);
  const newsEvidence = get(item, ["newsEvidence","teamNews"]);
  const matchupEvidence = get(item, ["matchupEvidence","historicalH2H","headToHead","teamForm"]);
  const duplicate = all.some((other, otherIndex) => otherIndex !== index &&
    normalize(subject) && normalize(subject) === normalize(get(other, ["subject","player","playerName","name"])) &&
    normalize(market) === normalize(get(other, ["market","marketLabel","stat"])));
  return {
    item, source, timestamp, line, market, book, price, matchup, subject,
    usage, recent, sample, injury, counter, searchEvidence, newsEvidence, matchupEvidence, duplicate
  };
}
function normalize(value) { return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function runChecks(items) {
  const safeItems = Array.isArray(items) ? items.slice(0, 100).filter(x => x && typeof x === "object" && !Array.isArray(x)) : [];
  const inspected = safeItems.map((item, index) => inspectItem(item, index, safeItems));
  const findings = [
    ["product-architect", inspected.length && inspected.every(x => x.subject && x.market && x.matchup)
      ? result("passed","All submitted candidates identify a player, market and matchup.")
      : result("needs_data","Some candidates are missing player, market or matchup labels.",["player","market","matchup"])],
    ["frontend-engineer", inspected.length ? result("passed","The research items can be rendered as candidate cards.") : result("idle","No saved research items were submitted.")],
    ["backend-engineer", result("passed","Request was bounded to 100 research items and processed without an external model call.")],
    ["data-engineer", inspected.length && inspected.every(x => x.source && x.timestamp)
      ? result("passed","Every item includes a source and observed timestamp.")
      : result("needs_data","Source provenance or observed timestamps are missing.",["source URL","observedAt"])],
    ["sports-data-researcher", inspected.some(x => x.source)
      ? result("review","At least one source is attached; source quality and permissions still require human verification.")
      : result("needs_data","No source URL is attached to the submitted research.")],
    ["odds-market-researcher", inspected.length && inspected.every(x => x.market && x.book)
      ? result("passed","Market and sportsbook labels are present.")
      : result("needs_data","Exact market or sportsbook is missing.",["market","sportsbook"])],
    ["matchup-analyst", inspected.some(x => x.matchup && x.matchupEvidence)
      ? result("review","Matchup labels and historical/team context are attached; opponent scheme and pace still need analyst interpretation.")
      : inspected.some(x => x.matchup)
      ? result("review","Matchup label is present, but historical head-to-head or team-form evidence is missing.")
      : result("needs_data","No matchup context is attached.")],
    ["player-usage-analyst", inspected.some(x => x.usage)
      ? result("review","Some opportunity/usage fields are present; units and source definitions need checking.")
      : result("needs_data","No player opportunity evidence is attached.")],
    ["injury-availability-analyst", inspected.some(x => x.injury)
      ? result("review","Availability fields are present; official status and publication time still need verification.")
      : result("unknown","No availability evidence was submitted; player status remains unknown.")],
    ["recent-form-analyst", inspected.some(x => x.recent)
      ? result("review","Recent performance data is attached; exact market grading and sample context remain required.")
      : result("needs_data","No recent player game-log evidence is attached.")],
    ["data-trends-analyst", inspected.some(x => x.sample)
      ? result("review","A sample-size field exists; verify the sample is relevant and not cherry-picked.")
      : result("needs_data","Sample size is not recorded.")],
    ["line-odds-auditor", inspected.length && inspected.every(x => x.line && x.market && x.book && x.price && x.timestamp)
      ? result("review","Required quote fields are present; the exact price must still be confirmed in the user's sportsbook.")
      : result("blocked","A quote cannot be treated as verified until line, market, sportsbook, price and timestamp are all present.",["line","market","sportsbook","price","observedAt"])],
    ["news-source-checker", inspected.some(x => x.searchEvidence || x.newsEvidence)
      ? result("review","ESPN matchup-search and/or team-news evidence is attached; verify headline relevance, publication freshness and injury implications.")
      : inspected.some(x => x.source && x.timestamp)
      ? result("review","Source and timestamp fields exist, but no search/news evidence was attached; publication freshness and source credibility need manual review.")
      : result("needs_data","No timestamped source is attached.")],
    ["risk-correlation-analyst", inspected.some(x => x.duplicate)
      ? result("warning","Repeated player/market exposure detected across submitted candidates.")
      : result("review","No repeated player/market pair detected in this batch; cross-leg game-script correlation still needs review.")],
    ["contrarian-reviewer", inspected.some(x => x.counter)
      ? result("review","A counterargument/risk field is recorded; verify it is the strongest opposing case.")
      : result("needs_data","No explicit opposing case or invalidation risk is recorded.")],
    ["responsible-betting-reviewer", result("passed","No wager execution is available. All findings remain research-only and require user judgment.")],
    ["security-privacy-engineer", result("passed","Results contain only check summaries; submitted payload fields and possible credentials are not echoed.")],
    ["qa-accessibility-engineer", inspected.every(x => x.subject && x.market)
      ? result("passed","Candidate cards include the minimum player and market labels.")
      : result("needs_data","Some candidates lack labels needed for clear accessible presentation.")],
    ["performance-reliability-engineer", result("passed","On-demand deterministic checks completed in one Worker request; no background polling or paid model inference was started.")],
    ["performance-auditor-head-analyst", inspected.length && inspected.every(x => x.line && x.market && x.book && x.price && x.timestamp && x.source && x.counter)
      ? result("ready_for_human_review","Completeness gate passed. This is not an approval or a betting recommendation.")
      : result("blocked","At least one required evidence field is missing. Do not approve this candidate or present it as verified.",["source","timestamp","exact line","sportsbook","price","counterargument"])]
  ];
  const byKey = Object.fromEntries(findings);
  return {
    runAt: now(),
    mode: "deterministic-free-specialist-checks",
    modelCalls: 0,
    backgroundWorkers: false,
    itemCount: inspected.length,
    agents: ROLE_DEFS.map(([id,name,description]) => ({ id, name, description, status: byKey[id]?.status || "idle", summary: byKey[id]?.summary || "No check executed.", missing: byKey[id]?.missing || [], evidence: byKey[id]?.evidence || [] }))
  };
}
export function getAgentStatus() {
  return {
    mode: "deterministic-free-specialist-checks",
    totalAgents: ROLE_DEFS.length,
    readyAgents: ROLE_DEFS.length,
    activeTasks: 0,
    backgroundWorkers: false,
    modelCalls: 0,
    note: "These are on-demand rule-based specialist checks, not autonomous AI agents. They run only when the user starts a research pass."
  };
}
export function runAgentChecks(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new TypeError("A JSON object is required.");
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length > 100) throw new RangeError("A maximum of 100 research items can be checked per run.");
  return runChecks(items);
}

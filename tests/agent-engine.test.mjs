import test from "node:test";
import assert from "node:assert/strict";
import { getAgentStatus, runAgentChecks } from "../worker/agents.js";

test("agent status reports honest free on-demand execution mode", () => {
  const status = getAgentStatus();
  assert.equal(status.totalAgents, 20);
  assert.equal(status.readyAgents, 20);
  assert.equal(status.activeTasks, 0);
  assert.equal(status.backgroundWorkers, false);
  assert.equal(status.modelCalls, 0);
});

test("all 20 specialist checks run without model calls", () => {
  const result = runAgentChecks({ items: [{ subject: "Test Player", market: "Receptions", matchup: "A vs B" }] });
  assert.equal(result.agents.length, 20);
  assert.equal(result.modelCalls, 0);
  assert.equal(result.backgroundWorkers, false);
  assert.ok(result.agents.some(agent => agent.id === "line-odds-auditor" && agent.status === "blocked"));
  assert.ok(result.agents.some(agent => agent.id === "performance-auditor-head-analyst" && agent.status === "blocked"));
});

test("complete provenance and quote fields only reach human review, never auto-approval", () => {
  const item = {
    subject: "Test Player", market: "Receptions", matchup: "A vs B", line: "4.5",
    book: "Example Book", odds: "-110", observedAt: new Date().toISOString(),
    source: "https://example.com/market", counterargument: "Role may change"
  };
  const result = runAgentChecks({ items: [item] });
  const head = result.agents.find(agent => agent.id === "performance-auditor-head-analyst");
  assert.equal(head.status, "ready_for_human_review");
  assert.ok(!result.agents.some(agent => agent.status === "approved"));
});

test("rejects malformed payloads and more than 100 items", () => {
  assert.throws(() => runAgentChecks([]), /JSON object/);
  assert.throws(() => runAgentChecks({ items: Array(101).fill({}) }), /maximum of 100/);
});


test("specialist review consumes shared ESPN league news, team news, and historical matchup evidence", () => {
  const result = runAgentChecks({ items: [{
    subject: "NBA Player", market: "Points", matchup: "Atlanta Hawks at Boston Celtics",
    source: "ESPN public athlete game logs", observedAt: new Date().toISOString(),
    playerGameLogs: [22, 24, 20], recentGames: [22, 24, 20], sampleSize: 3,
    availability: "CLEAR", injuryStatus: "not reported",
    searchEvidence: "ESPN matchup search returned current team context",
    newsEvidence: "ESPN team news: player role update",
    matchupEvidence: "Atlanta 3-1 vs Boston in the last 20 seasons",
    counterargument: "Actual book line and odds still need confirmation."
  }] });
  const news = result.agents.find(agent => agent.id === "news-source-checker");
  const matchup = result.agents.find(agent => agent.id === "matchup-analyst");
  assert.equal(news.status, "review");
  assert.match(news.summary, /team-news evidence is attached/);
  assert.ok(matchup.summary.includes("historical/team context are attached"));
});

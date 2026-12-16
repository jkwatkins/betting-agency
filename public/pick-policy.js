/* Conservative, price-aware selection rules shared by the live prop board. */
(function (root) {
  "use strict";

  function parseAmericanOdds(value) {
    if (value === null || value === undefined || value === "") return null;
    const normalized = String(value).trim().replace(/[−–]/g, "-").replace(/\s+/g, "");
    if (!/^[+-]?\d{2,4}$/.test(normalized)) return null;
    const odds = Number(normalized);
    if (!Number.isInteger(odds) || odds === 0 || Math.abs(odds) < 100) return null;
    return odds;
  }

  function isPreferredPrice(value) {
    const odds = parseAmericanOdds(value);
    return odds !== null && odds >= -130 && odds <= -110;
  }

  function isConservativeCandidate(candidate) {
    if (!candidate || !["OVER", "UNDER"].includes(String(candidate.side || "").toUpperCase())) return false;
    const line = Number(candidate.line);
    const projection = Number(candidate.projection);
    const hits = Number(candidate.hits);
    const total = Number(candidate.total);
    if (![line, projection, hits, total].every(Number.isFinite) || total < 4 || hits < 0 || hits > total) return false;
    if (hits / total < 0.8) return false;
    const side = String(candidate.side).toUpperCase();
    return side === "OVER" ? line < projection : line > projection;
  }

  root.BettingAgencyPickPolicy = Object.freeze({
    parseAmericanOdds,
    isPreferredPrice,
    isConservativeCandidate
  });
})(typeof window !== "undefined" ? window : globalThis);

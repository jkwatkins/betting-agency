import { createServer } from "node:http";
import { providerStatus, fetchPlayerProps } from "./providers.mjs";

const port = Number(process.env.PORT || 3000);
function sendJson(response, status, payload) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  response.end(JSON.stringify(payload));
}
const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", "http://localhost");
  if (request.method === "GET" && url.pathname === "/health") return sendJson(response, 200, { ok: true, service: "betting-agency-api" });
  if (request.method === "GET" && (url.pathname === "/api/status" || url.pathname === "/api/providers/status")) {
    return sendJson(response, 200, { provider: providerStatus(), liveDataConnected: false, note: "The feed is ready only after a free API key is configured and a props request succeeds." });
  }
  if (request.method === "GET" && url.pathname === "/api/fanduel/props") {
    try {
      const result = await fetchPlayerProps({ sport: url.searchParams.get("sport"), stat: url.searchParams.get("stat") || "", limit: url.searchParams.get("limit") || 100 });
      return sendJson(response, 200, result);
    } catch (error) {
      return sendJson(response, error.statusCode || 500, { error: error.message });
    }
  }
  return sendJson(response, 404, { error: "Not found" });
});
server.listen(port, () => console.log("Betting Agency API listening on port " + port));

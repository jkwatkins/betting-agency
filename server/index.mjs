import { createServer } from "node:http";
import { providerStatus, probeProvider } from "./providers.mjs";

const port = Number(process.env.PORT || 3000);

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(JSON.stringify(payload));
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", "http://localhost");

  if (request.method === "GET" && url.pathname === "/health") {
    return sendJson(response, 200, { ok: true, service: "betting-agency-api" });
  }

  if (request.method === "GET" && url.pathname === "/api/providers/status") {
    return sendJson(response, 200, {
      providers: providerStatus(),
      liveDataConnected: false,
      note: "A provider is active only after its server-side key and approved probe endpoint are configured and successfully checked."
    });
  }

  const match = url.pathname.match(/^\/api\/providers\/(sportsdataio|sportradar)\/probe$/);
  if (request.method === "POST" && match) {
    try {
      const result = await probeProvider(match[1]);
      return sendJson(response, result.ok ? 200 : 502, result);
    } catch (error) {
      return sendJson(response, error.statusCode || 500, {
        ok: false,
        provider: match[1],
        error: error.message
      });
    }
  }

  return sendJson(response, 404, { error: "Not found" });
});

server.listen(port, () => {
  console.log(`Betting Agency API listening on port ${port}`);
});

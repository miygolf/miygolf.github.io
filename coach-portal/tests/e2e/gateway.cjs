// Minimal stand-in for Supabase's API gateway: /auth/v1/* -> GoTrue, /rest/v1/* -> PostgREST, /storage/v1/* -> storage-api.
const http = require("http");
const route = (url) => {
  if (url.startsWith("/auth/v1/")) return { port: 9999, path: url.slice("/auth/v1".length) };
  if (url.startsWith("/rest/v1/")) return { port: 3001, path: url.slice("/rest/v1".length) };
  if (url.startsWith("/storage/v1/")) return { port: 5000, path: url.slice("/storage/v1".length) };
  return null;
};
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
http.createServer((req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); } // browsers upload straight to Storage (cross-origin)
  const r = route(req.url);
  if (!r) { res.writeHead(404); return res.end("not routed"); }
  const up = http.request({ host: "127.0.0.1", port: r.port, path: r.path, method: req.method, headers: req.headers }, (u) => {
    res.writeHead(u.statusCode, { ...u.headers, ...CORS }); u.pipe(res);
  });
  up.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
}).listen(54321, "127.0.0.1", () => console.log("gateway on 54321"));

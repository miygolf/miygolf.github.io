// Minimal stand-in for Supabase's API gateway: /auth/v1/* -> GoTrue, /rest/v1/* -> PostgREST.
const http = require("http");
const route = (url) => {
  if (url.startsWith("/auth/v1/")) return { port: 9999, path: url.slice("/auth/v1".length) };
  if (url.startsWith("/rest/v1/")) return { port: 3001, path: url.slice("/rest/v1".length) };
  return null;
};
http.createServer((req, res) => {
  const r = route(req.url);
  if (!r) { res.writeHead(404); return res.end("not routed"); }
  const up = http.request({ host: "127.0.0.1", port: r.port, path: r.path, method: req.method, headers: req.headers }, (u) => {
    res.writeHead(u.statusCode, u.headers); u.pipe(res);
  });
  up.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
}).listen(54321, "127.0.0.1", () => console.log("gateway on 54321"));

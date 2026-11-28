// A tiny static file server for the browser tests: serves the repository folder, like GitHub Pages.
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..", ".."), port = +process.argv[2] || 8766;
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".csv": "text/csv" };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  // An empty page on the same origin, for putting stored data in place before the app opens.
  if (p === "/__blank") { res.writeHead(200, { "Content-Type": "text/html" }); res.end("<!doctype html><title>blank</title>"); return; }
  if (p.endsWith("/")) p += "index.html";
  const file = path.join(root, p);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(data);
  });
}).listen(port, "127.0.0.1", () => console.log(`serving ${root} on http://localhost:${port}`));

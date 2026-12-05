import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

// Minimal static server for the built SPA. AppJet hosting runs this file; the
// Cloudflare Workers deployment keeps using wrangler.toml.
const root = resolve(process.env.STATIC_DIR || "dist");
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

async function findFile(pathname) {
  const decoded = decodeURIComponent(pathname.split("?")[0].split("#")[0]);
  const target = resolve(join(root, decoded));
  if (target !== root && !target.startsWith(root + sep)) return null;
  try {
    const info = await stat(target);
    if (info.isDirectory()) return findFile(join(decoded, "index.html"));
    if (info.isFile()) return target;
  } catch {
    return null;
  }
  return null;
}

function send(res, status, filePath, { immutable = false } = {}) {
  res.writeHead(status, {
    "content-type": MIME[extname(filePath).toLowerCase()] || "application/octet-stream",
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
  });
  createReadStream(filePath).pipe(res);
}

const server = createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD" }).end();
    return;
  }
  try {
    const file = await findFile(req.url || "/");
    if (file) {
      send(res, 200, file, { immutable: req.url.startsWith("/assets/") });
      return;
    }
    // Client-side routes fall back to the SPA shell.
    const shell = await findFile("/index.html");
    if (!shell) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
      return;
    }
    send(res, 200, shell);
  } catch {
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }).end("Server error");
  }
});

server.listen(port, host, () => {
  console.log(`Basin static server listening on http://${host}:${port}`);
});

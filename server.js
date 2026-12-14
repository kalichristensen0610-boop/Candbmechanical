const { createServer } = require("node:http");
const { createReadStream, existsSync } = require("node:fs");
const { readFile } = require("node:fs/promises");
const { extname, join, normalize } = require("node:path");
const tls = require("node:tls");
const net = require("node:net");
const next = require("next");
const { contactApi } = require("./lib/contact-handler");
const port = Number(process.env.PORT || 3000);
const root = process.cwd();
const staticDir = existsSync(join(root, ".next", "index.html")) ? join(root, ".next") : existsSync(join(root, "out", "index.html")) ? join(root, "out") : null;
const app = staticDir ? null : next({ dev: false });
const nextHandler = app ? app.getRequestHandler() : null;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".php": "text/plain; charset=utf-8",
};

async function requestHandler(request, response) {
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

    if ((request.method === "GET" && url.pathname === "/api/estimate-token") ||
        (request.method === "POST" && url.pathname === "/contact.php")) {
      const origin = new URL("http://" + request.headers.host);
      const options = { method: request.method, headers: request.headers };
      if (request.method === "POST") { options.body = request; options.duplex = "half"; }
      const result = await contactApi(new Request(new URL(request.url, origin), options), request.method === "GET");
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(await result.text());
      return;
    }
    if (url.pathname.endsWith(".php")) {
      sendJson(response, 404, {error: "Not found"});
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    if (staticDir) {
      serveStatic(url.pathname, request, response);
      return;
    }

    await nextHandler(request, response);
  } catch (error) {
    console.error(error);
    sendJson(response, error.statusCode || 500, { error: error.statusCode === 413 ? "Request is too large" : "Server error" });
  }
}

const start = () => {
  createServer(requestHandler).listen(port, () => {
    console.log(staticDir ? `C&B static site serving ${staticDir} on port ${port}` : `C&B Next app serving on port ${port}`);
  });
};

if (app) {
  app.prepare().then(start);
} else {
  start();
}

function serveStatic(pathname, request, response) {
  const cleanPath = decodeURIComponent(pathname).replace(/^\/+/, "");
  const publicDir = staticDir;
  const candidates = [];

  if (!cleanPath || cleanPath.endsWith("/")) {
    candidates.push(join(publicDir, cleanPath, "index.html"));
  } else {
    candidates.push(join(publicDir, cleanPath));
    candidates.push(join(publicDir, cleanPath, "index.html"));
    candidates.push(join(publicDir, `${cleanPath}.html`));
  }

  const filePath = candidates.find((candidate) => {
    const normalized = normalize(candidate);
    return normalized.startsWith(publicDir) && existsSync(normalized);
  });

  if (!filePath) {
    response.writeHead(404, { "Content-Type": mimeTypes[".html"] });
    createReadStream(join(publicDir, "404.html")).pipe(response);
    return;
  }

  response.writeHead(200, {
    "Content-Type": mimeTypes[extname(filePath).toLowerCase()] || "application/octet-stream",
    "Cache-Control": filePath.includes(`${join(publicDir, "_next")}`) ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate",
  });

  if (request.method === "HEAD") {
    response.end();
    return;
  }

  createReadStream(filePath).pipe(response);
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

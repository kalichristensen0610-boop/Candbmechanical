const { createServer } = require("node:http");
const { createReadStream, existsSync } = require("node:fs");
const { readFile } = require("node:fs/promises");
const { extname, join, normalize } = require("node:path");
const tls = require("node:tls");
const net = require("node:net");
const next = require("next");
const { randomBytes } = require("node:crypto");

// Bounded, short-lived state. Restarting clears tokens and clients refresh them.
const estimateTokens = new Map();
const estimateAttempts = new Map();
const tokenLifetime = 30 * 60 * 1000;
const requestWindow = 15 * 60 * 1000;

function cleanEntries(entries) {
  const now = Date.now();
  for (const [key, entry] of entries) {
    if (entry.expires <= now) entries.delete(key);
  }
}

function allowAttempt(key, maximum) {
  cleanEntries(estimateAttempts);
  let entry = estimateAttempts.get(key);
  if (!entry) {
    if (estimateAttempts.size >= 10000) return false;
    entry = { count: 0, expires: Date.now() + requestWindow };
    estimateAttempts.set(key, entry);
  }
  entry.count += 1;
  return entry.count <= maximum;
}

function requestAddress(request) {
  // Use the nearest proxy's appended address, never the user-supplied first hop.
  const forwarded = String(request.headers["x-forwarded-for"] || "").split(",").pop().trim();
  return forwarded || request.socket.remoteAddress || "unknown";
}

function sameSiteRequest(request) {
  const origin = request.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.host &&
      request.headers["sec-fetch-site"] !== "cross-site";
  } catch {
    return false;
  }
}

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

    if (request.method === "GET" && url.pathname === "/api/estimate-token") {
      response.setHeader("Cache-Control", "no-store, private");
      cleanEntries(estimateTokens);
      if (!allowAttempt("tokens:" + requestAddress(request), 120) || estimateTokens.size >= 10000) {
        sendJson(response, 429, { error: "Please wait before trying again." });
        return;
      }
      const token = randomBytes(32).toString("hex");
      estimateTokens.set(token, { created: Date.now(), expires: Date.now() + tokenLifetime });
      sendJson(response, 200, { token });
      return;
    }

    // The PHP file is a legacy mail handler. It must never be served as source.
    if (url.pathname.endsWith(".php") && !(request.method === "POST" && url.pathname === "/contact.php")) {
      sendJson(response, 404, { error: "Not found" });
      return;
    }

    if (request.method === "POST" && url.pathname === "/contact.php") {
      await handleContact(request, response);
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

async function handleContact(request, response) {
  response.setHeader("Cache-Control", "no-store, private");
  if (!sameSiteRequest(request)) {
    sendJson(response, 403, { error: "Please submit the form from our website." });
    return;
  }
  if (!allowAttempt("submissions:" + requestAddress(request), 20)) {
    response.setHeader("Retry-After", "900");
    sendJson(response, 429, { error: "Too many attempts. Please call us or try again later." });
    return;
  }

  const fields = await readFields(request);
  if (fields.website) {
    sendJson(response, 400, { error: "Unable to verify this request." });
    return;
  }
  const token = estimateTokens.get(fields.estimateToken);
  if (!token || token.expires <= Date.now() || Date.now() - token.created < 1500) {
    sendJson(response, 403, { error: "Please refresh the form and try again." });
    return;
  }

  const limits = { name: 120, phone: 40, email: 254, service: 200, location: 300, message: 5000 };
  for (const [field, maximum] of Object.entries(limits)) {
    if (typeof fields[field] !== "string" || !fields[field].trim() ||
        fields[field].length > maximum || (field !== "message" && /[\r\n]/.test(fields[field]))) {
      sendJson(response, 400, { error: "Please check your contact information and project details." });
      return;
    }
    fields[field] = fields[field].trim();
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email) ||
      !/^[+()\d.\s-]+$/.test(fields.phone) ||
      fields.phone.replace(/\D/g, "").length < 10 ||
      fields.phone.replace(/\D/g, "").length > 15) {
    sendJson(response, 400, { error: "Please enter a valid email address and phone number." });
    return;
  }
  // Consume before awaiting mail so concurrent requests cannot reuse a token.
  estimateTokens.delete(fields.estimateToken);
  if (!allowAttempt("email:" + fields.email.toLowerCase(), 3)) {
    sendJson(response, 429, { error: "Please call us to follow up on your estimate request." });
    return;
  }

  try {
    await sendMail(fields);
    sendJson(response, 200, { ok: true });
  } catch (error) {
    console.error("Contact form email failed:", error.message);
    sendJson(response, 500, { error: "Email delivery failed" });
  }
}

async function readFields(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 20000) {
      const error = new Error("Request is too large");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const contentType = request.headers["content-type"] || "";

  if (contentType.includes("application/json")) {
    return JSON.parse(body.toString("utf8") || "{}");
  }

  if (contentType.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(body.toString("utf8")));
  }

  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/)?.[1] || contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/)?.[2];
  if (!boundary) return {};

  const fields = {};
  const parts = body.toString("binary").split(`--${boundary}`);
  for (const part of parts) {
    const name = part.match(/name="([^"]+)"/)?.[1];
    if (!name) continue;
    const value = part.split("\r\n\r\n").slice(1).join("\r\n\r\n").replace(/\r\n--$/, "").replace(/\r\n$/, "");
    fields[name] = Buffer.from(value, "binary").toString("utf8").trim();
  }
  return fields;
}

function sendMail(fields) {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const portNumber = Number(process.env.SMTP_PORT || 465);
  const secure = String(process.env.SMTP_SECURE || "true") === "true";
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.CONTACT_FROM_EMAIL || `C&B Website <${user || "no-reply@candbmechanicalandgas.com"}>`;
  const to = process.env.CONTACT_TO_EMAILS || "Gary@CandBMechanical.com,Kalichristensen0610@gmail.com";

  if (!user || !pass) {
    throw new Error("Missing SMTP_USER or SMTP_PASS environment variable.");
  }

  const subject = `New C&B estimate request from ${fields.name}`;
  const body = [
    "New website estimate request",
    "",
    `Name: ${fields.name}`,
    `Phone: ${fields.phone}`,
    `Email: ${fields.email}`,
    `Service requested: ${fields.service}`,
    `Property/project location: ${fields.location}`,
    `Submitted: ${new Date().toLocaleString("en-US", { timeZone: "America/Boise" })}`,
    "",
    "Message:",
    fields.message,
  ].join("\n");

  const message = [
    `From: ${sanitizeHeader(from)}`,
    `To: ${sanitizeHeader(to)}`,
    `Reply-To: ${sanitizeHeader(fields.email)}`,
    `Subject: ${sanitizeHeader(subject)}`,
    "Content-Type: text/plain; charset=UTF-8",
    "",
    body,
  ].join("\r\n");

  return smtpSend({ host, portNumber, secure, user, pass, from, to, message });
}

function smtpSend({ host, portNumber, secure, user, pass, from, to, message }) {
  return new Promise((resolve, reject) => {
    const socket = secure ? tls.connect(portNumber, host) : net.connect(portNumber, host);
    const sender = extractEmail(from) || user;
    const recipients = to.split(",").map((item) => extractEmail(item) || item.trim()).filter(Boolean);
    const commands = [
      `EHLO ${host}`,
      "AUTH LOGIN",
      Buffer.from(user).toString("base64"),
      Buffer.from(pass).toString("base64"),
      `MAIL FROM:<${sender}>`,
      ...recipients.map((recipient) => `RCPT TO:<${recipient}>`),
      "DATA",
      `${message}\r\n.`,
      "QUIT",
    ];

    let index = 0;
    let buffer = "";

    socket.setEncoding("utf8");
    socket.setTimeout(15000);
    socket.on("error", reject);
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("SMTP connection timed out."));
    });
    socket.on("data", (chunk) => {
      buffer += chunk;
      if (!buffer.endsWith("\r\n")) return;
      const code = Number(buffer.slice(0, 3));
      if (code >= 400) {
        socket.destroy();
        reject(new Error(`SMTP rejected command: ${buffer.trim()}`));
        return;
      }
      buffer = "";
      if (index < commands.length) {
        socket.write(`${commands[index++]}\r\n`);
      } else {
        resolve();
      }
    });
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function extractEmail(value) {
  return String(value || "").match(/<([^>]+)>/)?.[1] || String(value || "").trim();
}

function sanitizeHeader(value) {
  return String(value || "").replace(/[\r\n]/g, " ");
}

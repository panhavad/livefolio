import { createReadStream, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { createApi } from "./api.js";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

// Images may come from any https site (project image URLs and snapshots), and the
// app's fonts come from Google Fonts. Everything else must come from this origin.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https: http:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

// The HTML shell must never be served from a browser or proxy cache, otherwise a visitor
// could keep loading an old bundle after a server update.
const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export const BUILD_COOKIE = "livefolio_build";

const isSecure = (req) =>
  Boolean(req.socket?.encrypted) || String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

// `npm run build` writes dist/version.json; it is re-read when it changes so the
// version endpoint always matches the bundle on disk.
function createVersionReader(distDir, fallback) {
  const file = path.join(distDir, "version.json");
  let cached = { mtimeMs: -1, value: fallback };
  return async () => {
    try {
      const info = await stat(file);
      if (info.mtimeMs !== cached.mtimeMs) {
        const parsed = JSON.parse(readFileSync(file, "utf8"));
        cached = { mtimeMs: info.mtimeMs, value: { version: String(parsed.version || ""), buildTime: String(parsed.buildTime || "") } };
      }
    } catch {
      cached = { mtimeMs: -1, value: fallback };
    }
    return cached.value;
  };
}

async function fileAt(filePath) {
  try {
    const info = await stat(filePath);
    return info.isFile() ? info : null;
  } catch {
    return null;
  }
}

export function createAppServer({ distDir, dataDir, version = { version: "dev", buildTime: "" } }) {
  const readVersion = createVersionReader(distDir, version);
  const handleApi = createApi({ dataDir, getVersion: readVersion });

  async function serveStatic(req, res, pathname) {
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      decoded = "/";
    }
    let filePath = path.join(distDir, path.normalize(decoded));
    if (!filePath.startsWith(distDir + path.sep) && filePath !== distDir) filePath = distDir;

    let info = await fileAt(filePath);
    const isAsset = pathname.startsWith("/assets/");
    if (!info) {
      // Unknown assets are real 404s; everything else is a client-side route.
      if (isAsset || path.extname(decoded)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE, ...SECURITY_HEADERS });
        return res.end("Not found\n");
      }
      filePath = path.join(distDir, "index.html");
      info = await fileAt(filePath);
      if (!info) {
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE });
        return res.end("App bundle not found. Run `npm run build` first.\n");
      }
    }

    const isHtml = path.extname(filePath).toLowerCase() === ".html";
    const headers = {
      "Content-Type": MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Content-Length": info.size,
      ...(isAsset ? { "Cache-Control": "public, max-age=31536000, immutable" } : NO_STORE),
      ...SECURITY_HEADERS,
    };
    if (isHtml) {
      headers["Content-Security-Policy"] = CONTENT_SECURITY_POLICY;
      if (isSecure(req)) headers["Strict-Transport-Security"] = "max-age=31536000";
      // A browser that last loaded an older build drops its HTTP cache for this site once,
      // so nothing stale survives an update. Session cookies are left alone.
      const { version: current } = await readVersion();
      const seen = readCookie(req, BUILD_COOKIE);
      if (seen && seen !== encodeURIComponent(current)) headers["Clear-Site-Data"] = '"cache"';
      headers["Set-Cookie"] = [
        `${BUILD_COOKIE}=${encodeURIComponent(current)}`,
        "Path=/",
        "SameSite=Lax",
        "Max-Age=31536000",
        isSecure(req) ? "Secure" : "",
      ].filter(Boolean).join("; ");
    }
    res.writeHead(200, headers);
    if (req.method === "HEAD") return res.end();
    createReadStream(filePath).pipe(res);
  }

  return createServer(async (req, res) => {
    let pathname;
    try {
      ({ pathname } = new URL(req.url, "http://localhost"));
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Bad request\n");
    }

    if (pathname === "/health") {
      res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      return res.end("healthy\n");
    }
    if (pathname.startsWith("/api/")) return handleApi(req, res);
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      return res.end();
    }
    return serveStatic(req, res, pathname);
  });
}

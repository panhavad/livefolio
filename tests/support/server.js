import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createAppServer } from "../../server/app.js";

// Keeps the background snapshot migration from running during tests.
process.env.LIVEFOLIO_MIGRATION_DELAY_MS ??= String(24 * 60 * 60 * 1000);

export async function tempDir(prefix = "livefolio-test-") {
  return mkdtemp(path.join(os.tmpdir(), prefix));
}

// A minimal built bundle so static-file behaviour can be tested without `npm run build`.
export async function fakeDist({ version = "2026.01.01-test" } = {}) {
  const dir = await tempDir("livefolio-dist-");
  await mkdir(path.join(dir, "assets"), { recursive: true });
  await writeFile(path.join(dir, "index.html"), "<!doctype html><title>Livefolio</title><div id=root></div>");
  await writeFile(path.join(dir, "assets", "index-abc123.js"), "console.log('app');");
  await writeFile(path.join(dir, "version.json"), JSON.stringify({ version, buildTime: "2026-01-01T00:00:00.000Z" }));
  return dir;
}

// Starts the real HTTP server on a random port with throwaway data.
export async function startServer({ distDir } = {}) {
  const dataDir = await tempDir();
  const dist = distDir || (await fakeDist());
  const server = createAppServer({ distDir: dist, dataDir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    dataDir,
    distDir: dist,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
      if (!distDir) await rm(dist, { recursive: true, force: true });
    },
  };
}

// A tiny fetch wrapper that remembers cookies like a browser would.
export function client(base) {
  const jar = new Map();
  async function request(pathname, { method = "GET", body, headers = {}, raw = false } = {}) {
    const init = { method, headers: { ...headers }, redirect: "manual" };
    if (jar.size) init.headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) {
      if (raw) init.body = body;
      else {
        init.headers["content-type"] ??= "application/json";
        init.body = JSON.stringify(body);
      }
    }
    const response = await fetch(base + pathname, init);
    for (const cookie of response.headers.getSetCookie?.() || []) {
      const [pair] = cookie.split(";");
      const index = pair.indexOf("=");
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (/Max-Age=0/i.test(cookie) || value === "") jar.delete(name);
      else jar.set(name, value);
    }
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Not JSON (static files).
    }
    return { status: response.status, headers: response.headers, text, json };
  }
  return { request, jar };
}

let counter = 0;
export const uniqueEmail = () => `user${Date.now()}${counter++}@example.com`;

export const signup = (api, { name = "Test User", email = uniqueEmail(), password = "correct-horse-42", ...rest } = {}) =>
  api.request("/api/auth/signup", { method: "POST", body: { name, email, password, ...rest } });

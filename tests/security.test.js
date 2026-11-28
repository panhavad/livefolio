import assert from "node:assert/strict";
import { exec } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { isPrivateAddress } from "../server/network.js";
import { assertPublicUrl, detectBotCheck } from "../server/snapshot.js";
import { client, signup, startServer, uniqueEmail } from "./support/server.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let app;
before(async () => {
  app = await startServer();
});
after(() => app.close());

describe("Security: authentication", () => {
  test("passwords are stored as scrypt hashes, never in plain text", async () => {
    const password = "plain-text-should-not-appear";
    await signup(client(app.base), { password });
    const raw = await readFile(path.join(app.dataDir, "db.json"), "utf8");
    assert.ok(!raw.includes(password));
    assert.match(raw, /scrypt\$/);
  });

  test("session cookie is HttpOnly and SameSite=Lax", async () => {
    const res = await signup(client(app.base));
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("livefolio_session="));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
  });

  test("session cookie is Secure behind HTTPS", async () => {
    const res = await client(app.base).request("/api/auth/signup", {
      method: "POST",
      headers: { "x-forwarded-proto": "https" },
      body: { name: "Secure User", email: uniqueEmail(), password: "correct-horse-42" },
    });
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("livefolio_session="));
    assert.match(cookie, /Secure/);
  });

  test("wrong credentials give one generic message for known and unknown emails", async () => {
    const email = uniqueEmail();
    await signup(client(app.base), { email });
    const wrongPassword = await client(app.base).request("/api/auth/login", { method: "POST", body: { email, password: "nope-nope-nope" } });
    const unknown = await client(app.base).request("/api/auth/login", { method: "POST", body: { email: uniqueEmail(), password: "nope-nope-nope" } });
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrongPassword.json.error, unknown.json.error);
  });

  test("repeated failed logins are rate limited", async () => {
    const email = uniqueEmail();
    await signup(client(app.base), { email });
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await client(app.base).request("/api/auth/login", { method: "POST", body: { email, password: "wrong-password" } });
    }
    assert.equal(last.status, 429);
  });

  test("short passwords are rejected", async () => {
    const res = await signup(client(app.base), { password: "short" });
    assert.equal(res.status, 400);
  });

  test("logging out invalidates the session on the server", async () => {
    const api = client(app.base);
    await signup(api);
    const stolen = [...api.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    await api.request("/api/auth/logout", { method: "POST", body: {} });
    const replay = await fetch(`${app.base}/api/auth/session`, { headers: { cookie: stolen } }).then((r) => r.json());
    assert.equal(replay.user, null);
  });
});

describe("Security: authorization and request forgery", () => {
  test("saving a portfolio requires a session", async () => {
    const res = await client(app.base).request("/api/portfolio", { method: "PUT", body: { data: {} } });
    assert.equal(res.status, 401);
  });

  test("cross-site requests are blocked", async () => {
    const api = client(app.base);
    const { json } = await signup(api);
    const res = await api.request("/api/portfolio", { method: "PUT", headers: { origin: "https://evil.example" }, body: { data: json.data } });
    assert.equal(res.status, 403);
  });

  test("form-encoded (non-JSON) mutations are refused", async () => {
    const res = await client(app.base).request("/api/auth/login", {
      method: "POST",
      raw: true,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "email=a@b.co&password=x",
    });
    assert.equal(res.status, 415);
  });

  test("users cannot reference another user's stored images", async () => {
    const api = client(app.base);
    const { json } = await signup(api);
    const project = { id: 1, title: "X", url: "https://example.com", image: "/api/images/AAAAAAAAAAAAAAAAAAAAAA.png", imageSource: "upload" };
    const res = await api.request("/api/portfolio", { method: "PUT", body: { data: { ...json.data, projects: [project] } } });
    assert.equal(res.status, 400);
  });

  test("uploads that are not real images are rejected", async () => {
    const api = client(app.base);
    await signup(api);
    const res = await api.request("/api/images", { method: "POST", raw: true, headers: { "content-type": "image/png" }, body: "<script>alert(1)</script>" });
    assert.equal(res.status, 415);
  });

  test("oversized request bodies are rejected", async () => {
    const api = client(app.base);
    await signup(api);
    const res = await api.request("/api/portfolio", { method: "PUT", body: { data: { padding: "x".repeat(1_200_000) } } });
    assert.equal(res.status, 413);
  });

  test("javascript: URLs are not accepted as project links", async () => {
    const api = client(app.base);
    const { json } = await signup(api);
    const project = { id: 1, title: "X", url: "javascript:alert(1)" };
    const res = await api.request("/api/portfolio", { method: "PUT", body: { data: { ...json.data, projects: [project] } } });
    assert.equal(res.status, 400);
  });
});

describe("Security: HTTP hardening", () => {
  test("HTML responses carry a strict Content-Security-Policy and framing protection", async () => {
    const res = await client(app.base).request("/");
    const csp = res.headers.get("content-security-policy");
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("cross-origin-opener-policy"), "same-origin");
  });

  test("HSTS is sent behind HTTPS", async () => {
    const res = await client(app.base).request("/", { headers: { "x-forwarded-proto": "https" } });
    assert.match(res.headers.get("strict-transport-security"), /max-age=\d+/);
  });

  test("path traversal cannot read files outside the bundle", async () => {
    for (const attempt of ["/..%2f..%2fpackage.json", "/%2e%2e/%2e%2e/package.json", "/assets/..%2f..%2fdb.json"]) {
      const res = await fetch(app.base + attempt);
      const body = await res.text();
      assert.ok(!body.includes('"dependencies"'), `leaked file for ${attempt}`);
      assert.ok(!body.includes("passwordHash"), `leaked data for ${attempt}`);
    }
  });

  test("API errors never leak stack traces", async () => {
    const res = await client(app.base).request("/api/auth/login", { method: "POST", raw: true, headers: { "content-type": "application/json" }, body: "{bad json" });
    assert.equal(res.status, 400);
    assert.ok(!/at .+\.js:\d+/.test(res.text));
  });
});

describe("Security: server-side request forgery guard", () => {
  test("private, loopback and cloud metadata addresses are treated as private", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.5", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"]) {
      assert.equal(isPrivateAddress(address), true, address);
    }
    assert.equal(isPrivateAddress("93.184.216.34"), false);
  });

  test("snapshots refuse internal targets and odd schemes", async () => {
    for (const target of ["http://127.0.0.1/", "http://localhost/", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd", "http://user:pass@example.com/", "http://example.com:22/"]) {
      await assert.rejects(assertPublicUrl(target), target);
    }
  });

  test("bot-check interstitials are recognised", () => {
    assert.ok(detectBotCheck({ status: 403, title: "Just a moment..." }));
    assert.equal(detectBotCheck({ status: 200, title: "My portfolio", text: "Welcome to my work" }), null);
  });
});

describe("Security: dependencies", () => {
  test("no high or critical vulnerabilities in production dependencies (npm audit)", async (t) => {
    const audit = () => new Promise((resolve) => {
      exec("npm audit --omit=dev --json", { cwd: root, timeout: 90_000, maxBuffer: 20 * 1024 * 1024 }, (error, stdout) => resolve(stdout || ""));
    });
    let report;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        report = JSON.parse(await audit());
      } catch {
        report = { error: { summary: "no JSON output" } };
      }
      if (!report.error) break;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    if (report.error) {
      // The advisory service can be unreachable or rate limited; CI runs this check too.
      t.skip(`npm audit service unavailable: ${String(report.error.summary || report.error.detail || "unknown").slice(0, 120)}`);
      return;
    }
    const counts = report.metadata?.vulnerabilities || {};
    assert.equal((counts.high || 0) + (counts.critical || 0), 0, JSON.stringify(counts));
  });
});

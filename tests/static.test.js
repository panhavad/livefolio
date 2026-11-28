import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { client, startServer } from "./support/server.js";

let app;
before(async () => {
  app = await startServer();
});
after(() => app.close());

describe("Cache: updates reach users immediately", () => {
  test("the HTML shell is never cached", async () => {
    const res = await client(app.base).request("/");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control"), /no-store/);
    assert.match(res.headers.get("cache-control"), /must-revalidate/);
    assert.equal(res.headers.get("pragma"), "no-cache");
  });

  test("client-side routes also get the uncached shell", async () => {
    for (const route of ["/studio", "/p/maya-chen"]) {
      const res = await client(app.base).request(route);
      assert.equal(res.status, 200);
      assert.match(res.text, /<div id=root>/);
      assert.match(res.headers.get("cache-control"), /no-store/);
    }
  });

  test("hashed assets are cached forever (their names change on every build)", async () => {
    const res = await client(app.base).request("/assets/index-abc123.js");
    assert.match(res.headers.get("cache-control"), /immutable/);
  });

  test("version.json is never cached", async () => {
    const res = await client(app.base).request("/version.json");
    assert.match(res.headers.get("cache-control"), /no-store/);
  });

  test("a missing old asset is a real 404, not the HTML shell", async () => {
    const res = await client(app.base).request("/assets/index-old999.js");
    assert.equal(res.status, 404);
  });

  test("the HTML shell records the build in a cookie", async () => {
    const res = await client(app.base).request("/");
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("livefolio_build="));
    assert.match(cookie, /livefolio_build=2026\.01\.01-test/);
    assert.equal(res.headers.get("clear-site-data"), null);
  });

  test("a browser that last saw an older build has its HTTP cache cleared once", async () => {
    const api = client(app.base);
    await api.request("/");
    api.jar.set("livefolio_build", "2025.01.01-old");
    const stale = await api.request("/");
    assert.equal(stale.headers.get("clear-site-data"), '"cache"');
    const fresh = await api.request("/");
    assert.equal(fresh.headers.get("clear-site-data"), null);
  });

  test("a new build on disk is picked up without restarting the server", async () => {
    await writeFile(path.join(app.distDir, "version.json"), JSON.stringify({ version: "2026.02.02-next", buildTime: "" }));
    // Make sure the file's modification time differs from the previous read.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await writeFile(path.join(app.distDir, "version.json"), JSON.stringify({ version: "2026.02.02-next", buildTime: "" }));
    const res = await client(app.base).request("/api/version");
    assert.equal(res.json.version, "2026.02.02-next");
  });

  test("/health responds for container health checks", async () => {
    const res = await client(app.base).request("/health");
    assert.equal(res.status, 200);
    assert.equal(res.text.trim(), "healthy");
  });
});

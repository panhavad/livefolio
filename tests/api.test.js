import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { client, signup, startServer, uniqueEmail } from "./support/server.js";

let app;
before(async () => {
  app = await startServer();
});
after(() => app.close());

describe("Accounts", () => {
  test("sign up creates a session and a draft portfolio", async () => {
    const api = client(app.base);
    const email = uniqueEmail();
    const res = await signup(api, { name: "Ada Lovelace", email });
    assert.equal(res.status, 201);
    assert.equal(res.json.user.email, email);
    assert.equal(res.json.data.slug, "ada-lovelace");
    assert.equal(res.json.data.published, false);
    const session = await api.request("/api/auth/session");
    assert.equal(session.json.user.email, email);
  });

  test("duplicate email is rejected", async () => {
    const email = uniqueEmail();
    await signup(client(app.base), { email });
    const res = await signup(client(app.base), { email });
    assert.equal(res.status, 409);
  });

  test("login, logout and session lifecycle", async () => {
    const email = uniqueEmail();
    await signup(client(app.base), { email });
    const api = client(app.base);
    const login = await api.request("/api/auth/login", { method: "POST", body: { email, password: "correct-horse-42" } });
    assert.equal(login.status, 200);
    assert.equal((await api.request("/api/auth/session")).json.user.email, email);
    await api.request("/api/auth/logout", { method: "POST", body: {} });
    assert.equal((await api.request("/api/auth/session")).json.user, null);
  });
});

describe("Onboarding tour", () => {
  test("new accounts start with the tour pending", async () => {
    const res = await signup(client(app.base));
    assert.equal(res.json.data.tourCompleted, false);
  });

  test("finishing the tour is saved on the account", async () => {
    const api = client(app.base);
    const { json } = await signup(api);
    const saved = await api.request("/api/portfolio", { method: "PUT", body: { data: { ...json.data, tourCompleted: true } } });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.data.tourCompleted, true);
    assert.equal((await api.request("/api/auth/session")).json.data.tourCompleted, true);
  });

  test("data saved before the tour existed is treated as already toured (backward compatible)", async () => {
    const api = client(app.base);
    const { json } = await signup(api);
    const { tourCompleted, ...legacy } = json.data;
    const saved = await api.request("/api/portfolio", { method: "PUT", body: { data: legacy } });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.data.tourCompleted, true);
  });
});

describe("Appearance", () => {
  test("sign up keeps the dark/light choice made before the account existed", async () => {
    const dark = await signup(client(app.base), { studioDark: true });
    const light = await signup(client(app.base));
    assert.equal(dark.json.data.studioDark, true);
    assert.equal(light.json.data.studioDark, false);
  });

  test("the studio appearance can be switched and is saved", async () => {
    const api = client(app.base);
    const { json } = await signup(api);
    const saved = await api.request("/api/portfolio", { method: "PUT", body: { data: { ...json.data, studioDark: true } } });
    assert.equal(saved.json.data.studioDark, true);
  });
});

describe("Portfolios", () => {
  test("projects are saved and shown on the published public page", async () => {
    const api = client(app.base);
    const { json } = await signup(api, { name: "Grace Hopper" });
    const project = { id: 1, title: "Compiler", url: "https://example.com", description: "First one", status: "active", imageSource: "url", image: "https://example.com/a.png" };
    const hidden = { ...project, id: 2, title: "Secret", status: "inactive" };
    const data = { ...json.data, published: true, projects: [project, hidden] };
    assert.equal((await api.request("/api/portfolio", { method: "PUT", body: { data } })).status, 200);
    const publicPage = await client(app.base).request(`/api/portfolios/${json.data.slug}`);
    assert.equal(publicPage.status, 200);
    assert.deepEqual(publicPage.json.portfolio.projects.map((p) => p.title), ["Compiler"]);
  });

  test("unpublished portfolios are not public", async () => {
    const { json } = await signup(client(app.base));
    const res = await client(app.base).request(`/api/portfolios/${json.data.slug}`);
    assert.equal(res.status, 404);
  });

  test("public URLs must be unique", async () => {
    const first = await signup(client(app.base));
    const api = client(app.base);
    const second = await signup(api);
    const res = await api.request("/api/portfolio", { method: "PUT", body: { data: { ...second.json.data, slug: first.json.data.slug } } });
    assert.equal(res.status, 409);
  });

  test("existing db.json without newer fields still loads (backward compatible)", async () => {
    const api = client(app.base);
    const email = uniqueEmail();
    await signup(api, { email });
    const db = JSON.parse(await readFile(path.join(app.dataDir, "db.json"), "utf8"));
    const user = Object.values(db.users).find((u) => u.email === email);
    assert.ok(user.passwordHash.startsWith("scrypt$"));
    const session = await api.request("/api/auth/session");
    assert.equal(session.status, 200);
  });
});

describe("Version", () => {
  test("/api/version reports the deployed build", async () => {
    const res = await client(app.base).request("/api/version");
    assert.equal(res.status, 200);
    assert.equal(res.json.version, "2026.01.01-test");
    assert.match(res.headers.get("cache-control"), /no-store/);
  });
});

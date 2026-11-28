import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

describe("Deployment: docker-compose.yml", () => {
  const compose = read("docker-compose.yml");

  test("is named docker-compose.yml (no other compose file)", () => {
    assert.ok(!existsSync(path.join(root, "compose.yml")));
  });

  test("builds the app locally instead of pulling an application image", () => {
    assert.match(compose, /^\s+build:/m);
    assert.match(compose, /pull_policy:\s*build/);
  });

  test("joins the external tunnel_net network", () => {
    assert.match(compose, /^networks:\s*\n\s+tunnel_net:\s*\n\s+external:\s*true/m);
    assert.match(compose, /^\s+networks:\s*\n\s+-\s*tunnel_net/m);
  });

  test("does not publish any host ports", () => {
    assert.doesNotMatch(compose, /^\s+ports:/m);
  });

  test("listens on port 80 inside the container", () => {
    assert.match(compose, /PORT:\s*"80"/);
    assert.match(compose, /127\.0\.0\.1:80\/health/);
  });

  test("has no auto-updater service", () => {
    assert.doesNotMatch(compose, /updater|watchtower|docker\.sock/i);
  });
});

describe("Deployment: Dockerfile", () => {
  const dockerfile = read("Dockerfile");

  test("defaults to port 80", () => {
    assert.match(dockerfile, /PORT=80\b/);
    assert.match(dockerfile, /^EXPOSE 80$/m);
  });

  test("contains no auto-update scripts", () => {
    assert.doesNotMatch(dockerfile, /updater|watchtower|cron|git pull/i);
    assert.ok(!existsSync(path.join(root, "deploy", "updater")));
  });

  test("runs as a non-root user", () => {
    assert.match(dockerfile, /^USER node$/m);
  });
});

describe("Deployment: server", () => {
  test("listens on port 80 by default", () => {
    assert.match(read("server/index.js"), /process\.env\.PORT \|\| 80\)/);
  });
});

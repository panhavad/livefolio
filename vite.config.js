import { execSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createApi } from "./server/api.js";

function git(args) {
  try {
    return execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

function formatDate(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

// Version format: YYYY.MM.DD-<short commit>. The date comes from the latest commit
// (in the committer's timezone); uncommitted local changes use today's date and a "-dirty" suffix.
// CI passes APP_VERSION explicitly because the Docker build context excludes .git.
function resolveVersion() {
  if (process.env.APP_VERSION) return process.env.APP_VERSION;

  const commit = git("rev-parse --short=7 HEAD");
  if (!commit) return `${formatDate(new Date())}-local`;

  if (git("status --porcelain")) return `${formatDate(new Date())}-${commit}-dirty`;

  const commitDate = git("log -1 --format=%cd --date=format:%Y.%m.%d");
  return `${commitDate}-${commit}`;
}

// Serves the same /api routes as server/index.js during `npm run dev` and `npm run preview`,
// and writes dist/version.json so the production server can report the deployed build.
function livefolioApi(buildInfo) {
  let handleApi;
  // `vite preview` serves an earlier build, so report that build's version, not this config's.
  const builtVersion = async () => {
    try {
      return JSON.parse(await readFile(path.resolve("dist", "version.json"), "utf8"));
    } catch {
      return buildInfo;
    }
  };
  const mount = (getVersion) => (server) => {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith("/api/")) return next();
      handleApi ??= createApi({ dataDir: path.resolve(process.env.DATA_DIR || ".data"), getVersion });
      handleApi(req, res);
    });
  };
  return {
    name: "livefolio-api",
    configureServer: mount(async () => buildInfo),
    configurePreviewServer: mount(builtVersion),
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: `${JSON.stringify(buildInfo)}\n` });
    },
  };
}

const buildInfo = { version: resolveVersion(), buildTime: new Date().toISOString() };

export default defineConfig({
  plugins: [react(), livefolioApi(buildInfo)],
  define: {
    __APP_VERSION__: JSON.stringify(buildInfo.version),
    __APP_BUILD_TIME__: JSON.stringify(buildInfo.buildTime),
  },
});

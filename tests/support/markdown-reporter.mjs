import { execSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

// node:test reporter that saves a Markdown report to test-reports/ after every run
// (and appends a one-line entry to test-reports/history.md).
const CATEGORIES = {
  "api.test.js": "Features and API",
  "security.test.js": "Security",
  "static.test.js": "Caching and updates",
  "deployment.test.js": "Docker and deployment",
  "ui-source.test.js": "UI source rules",
  "e2e.test.js": "UI end-to-end (browser)",
};

const git = (args) => {
  try {
    return execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
};

const escapeCell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export default async function* markdownReporter(source) {
  const started = Date.now();
  const stacks = new Map();
  const results = [];

  for await (const event of source) {
    const data = event.data || {};
    const file = data.file ? path.basename(data.file) : "unknown";
    if (event.type === "test:start") {
      const stack = stacks.get(file) || [];
      stack[data.nesting] = data.name;
      stack.length = data.nesting + 1;
      stacks.set(file, stack);
    }
    if ((event.type === "test:pass" || event.type === "test:fail") && data.details?.type !== "suite") {
      if (data.name === data.file || data.name === file) continue;
      const suite = (stacks.get(file) || []).slice(0, data.nesting).filter(Boolean).join(" > ");
      results.push({
        file,
        suite,
        name: data.name,
        status: data.skip !== undefined && data.skip !== false ? "skip" : data.todo ? "todo" : event.type === "test:pass" ? "pass" : "fail",
        reason: typeof data.skip === "string" ? data.skip : "",
        ms: data.details?.duration_ms || 0,
        error: data.details?.error ? String(data.details.error.cause?.message || data.details.error.message || data.details.error) : "",
      });
    }
  }

  const count = (status, list = results) => list.filter((r) => r.status === status).length;
  const total = results.length;
  const passed = count("pass");
  const failed = count("fail");
  const skipped = count("skip") + count("todo");
  const commit = git("rev-parse --short=7 HEAD") || "unknown";
  const dirty = git("status --porcelain") ? " (with uncommitted changes)" : "";
  const now = new Date();
  const outcome = failed ? "FAILED" : "PASSED";

  const lines = [
    "# Livefolio test report",
    "",
    `- **Result:** ${outcome}`,
    `- **Date:** ${now.toISOString()}`,
    `- **Commit:** \`${commit}\`${dirty}`,
    `- **Node.js:** ${process.version} on ${process.platform}`,
    `- **Duration:** ${((Date.now() - started) / 1000).toFixed(1)} s`,
    "",
    "## Summary",
    "",
    "| Category | Passed | Failed | Skipped | Total |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  const files = [...new Set(results.map((r) => r.file))];
  for (const file of files) {
    const list = results.filter((r) => r.file === file);
    lines.push(`| ${CATEGORIES[file] || file} | ${count("pass", list)} | ${count("fail", list)} | ${count("skip", list) + count("todo", list)} | ${list.length} |`);
  }
  lines.push(`| **All** | **${passed}** | **${failed}** | **${skipped}** | **${total}** |`, "");

  if (failed) {
    lines.push("## Failures", "");
    for (const r of results.filter((item) => item.status === "fail")) {
      lines.push(`- **${escapeCell(r.suite)} > ${escapeCell(r.name)}** (${r.file}): ${escapeCell(r.error)}`);
    }
    lines.push("");
  }

  lines.push("## Details", "");
  for (const file of files) {
    lines.push(`### ${CATEGORIES[file] || file} (\`tests/${file}\`)`, "", "| Group | Test | Result | Time |", "| --- | --- | --- | ---: |");
    for (const r of results.filter((item) => item.file === file)) {
      const result = r.status === "pass" ? "Pass" : r.status === "fail" ? "**Fail**" : `Skipped${r.reason ? `: ${escapeCell(r.reason)}` : ""}`;
      lines.push(`| ${escapeCell(r.suite)} | ${escapeCell(r.name)} | ${result} | ${Math.round(r.ms)} ms |`);
    }
    lines.push("");
  }

  const reportDir = path.join(process.cwd(), "test-reports");
  const shotsDir = path.join(reportDir, "screenshots");
  if (existsSync(shotsDir)) {
    const shots = readdirSync(shotsDir).filter((name) => name.endsWith(".png")).sort();
    if (shots.length) {
      lines.push("## Screenshots from the end-to-end run", "");
      for (const name of shots) lines.push(`![${name.replace(/\.png$/, "")}](screenshots/${name})`, "");
    }
  }

  mkdirSync(reportDir, { recursive: true });
  const reportFile = path.join(reportDir, "test-report.md");
  writeFileSync(reportFile, `${lines.join("\n").trimEnd()}\n`);

  const historyFile = path.join(reportDir, "history.md");
  if (!existsSync(historyFile)) {
    writeFileSync(historyFile, "# Test run history\n\n| Date | Commit | Result | Passed | Failed | Skipped | Total |\n| --- | --- | --- | ---: | ---: | ---: | ---: |\n");
  }
  appendFileSync(historyFile, `| ${now.toISOString()} | \`${commit}\`${dirty ? " (dirty)" : ""} | ${outcome} | ${passed} | ${failed} | ${skipped} | ${total} |\n`);

  yield `\nTest report saved to ${path.relative(process.cwd(), reportFile)} (${passed} passed, ${failed} failed, ${skipped} skipped)\n`;
}

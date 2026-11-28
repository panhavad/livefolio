import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EMOJI = /(?![\u00a9\u00ae\u2122])[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu;

const filesIn = (dir) => readdirSync(path.join(root, dir)).flatMap((name) => {
  const rel = path.join(dir, name);
  return statSync(path.join(root, rel)).isDirectory() ? filesIn(rel) : [rel];
});

describe("UI source", () => {
  test("no emojis in the app, server messages, or docs", () => {
    const files = [...filesIn("src"), ...filesIn("server"), "index.html", "README.md"];
    const found = files.flatMap((file) => {
      const matches = readFileSync(path.join(root, file), "utf8").match(EMOJI) || [];
      return matches.map((char) => `${file}: U+${char.codePointAt(0).toString(16).toUpperCase()}`);
    });
    assert.deepEqual(found, []);
  });

  test("every text field in the app is wrapped with an icon", () => {
    const source = readFileSync(path.join(root, "src", "main.jsx"), "utf8");
    const bare = [...source.matchAll(/<(input|select|textarea)\b[^>]*>/g)]
      .filter((match) => !/\bhidden\b/.test(match[0]))
      .filter((match) => {
        const before = source.slice(Math.max(0, match.index - 220), match.index);
        return !/<IconField\b[^>]*>\s*$/.test(before) && !/icon-field-icon[^>]*\/>\s*<span>[^<]*<\/span>\s*$/.test(before);
      })
      .map((match) => match[0].slice(0, 80));
    assert.deepEqual(bare, []);
  });
});

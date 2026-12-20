import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { loadPacks, composeOrder } from "./packs.mjs";

const IGNORE_LINES = [".clean-claude/.state/", ".clean-claude/.tmp/"];

// Copies helper scripts and the project's packs into <root>/.clean-claude/. Never overwrites a differing file.
export function vendor({ root, packsDir, packIds, scriptsDir }) {
  const packs = loadPacks(packsDir);
  const known = new Set(packs.map((p) => p.id));
  const unknown = packIds.filter((id) => !known.has(id));
  if (unknown.length) throw new Error(`unknown pack ids: ${unknown.join(", ")}`);

  const files = readdirSync(scriptsDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".mjs"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => ({ rel: `.clean-claude/bin/${e.name}`, content: readFileSync(join(scriptsDir, e.name)) }));
  for (const p of composeOrder(packs, packIds)) {
    files.push({ rel: `.clean-claude/packs/${p.id}.md`, content: readFileSync(join(packsDir, p.path)) });
  }

  const written = [];
  const skipped = [];
  for (const { rel, content } of files) {
    const dest = join(root, rel);
    if (existsSync(dest)) {
      if (!readFileSync(dest).equals(content)) skipped.push(rel);
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content);
    written.push(rel);
  }

  const gi = join(root, ".gitignore");
  const current = existsSync(gi) ? readFileSync(gi, "utf8") : "";
  const have = new Set(current.split("\n").map((l) => l.trim()));
  const missing = IGNORE_LINES.filter((l) => !have.has(l));
  if (missing.length) {
    const sep = current === "" || current.endsWith("\n") ? "" : "\n";
    writeFileSync(gi, `${current}${sep}${missing.join("\n")}\n`);
    written.push(".gitignore");
  }
  return { written, skipped };
}

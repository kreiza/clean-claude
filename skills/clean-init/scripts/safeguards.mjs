import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve, relative, isAbsolute, basename } from "node:path";
import { toPosix, matchGlob } from "./glob.mjs";

export class SafeguardsError extends Error {
  constructor(message) {
    super(message);
    this.name = "SafeguardsError";
  }
}

export function findProjectRoot(startDir) {
  let dir = resolve(startDir);
  for (;;) {
    if (existsSync(join(dir, ".clean-claude"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function loadSafeguards(root) {
  const file = join(root, ".clean-claude", "safeguards.json");
  if (!existsSync(file)) return { areas: [] };
  let data;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new SafeguardsError(`${file}: invalid JSON (${e.message})`);
  }
  if (!data || !Array.isArray(data.areas)) throw new SafeguardsError(`${file}: missing "areas" array`);
  data.areas.forEach((a, i) => {
    const bad = (why) => new SafeguardsError(`${file}: areas[${i}] ${why}`);
    if (!a || typeof a !== "object" || Array.isArray(a)) throw bad("must be an object");
    if (typeof a.id !== "string" || !a.id) throw bad('needs a non-empty string "id"');
    if (!Array.isArray(a.paths) || !a.paths.every((g) => typeof g === "string")) throw bad('"paths" must be an array of strings');
    const briefOk = typeof a.brief === "string" || (Array.isArray(a.brief) && a.brief.length > 0 && a.brief.every((x) => typeof x === "string"));
    if (!briefOk) throw bad('"brief" must be a string or a non-empty array of strings');
  });
  return data;
}

// realpath of the longest existing ancestor, with the non-existent tail re-appended.
function realResolve(abs) {
  const tail = [];
  let cur = abs;
  for (;;) {
    try {
      return join(realpathSync.native(cur), ...tail.reverse());
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return abs;
      tail.push(basename(cur));
      cur = parent;
    }
  }
}

const relInside = (root, abs) => {
  const rel = toPosix(relative(root, abs));
  return !rel || rel === ".." || rel.startsWith("../") || isAbsolute(rel) ? null : rel;
};

// Root-relative POSIX paths of filePath (lexical and symlink-resolved); empty when outside root.
export function relativePaths(root, filePath) {
  const lexRoot = resolve(root);
  const abs = resolve(lexRoot, toPosix(filePath));
  return [
    ...new Set([relInside(lexRoot, abs), relInside(realResolve(lexRoot), realResolve(abs))].filter(Boolean)),
  ];
}

export function matchSensitive(root, filePath, safeguards) {
  const rels = relativePaths(root, filePath);
  return safeguards.areas
    .filter((a) => a.paths.some((g) => rels.some((r) => matchGlob(r, g))))
    .map((a) => a.id);
}

// Project review docs used as briefs: file-path briefs outside .clean-claude/ (inline briefs contain whitespace).
export function briefPaths(safeguards) {
  const all = safeguards.areas.flatMap((a) => (Array.isArray(a.brief) ? a.brief : [a.brief]));
  const paths = all
    .filter((b) => b && !/\s/.test(b))
    .map((b) => toPosix(b).replace(/^\.\//, ""))
    .filter((b) => !b.toLowerCase().startsWith(".clean-claude/"));
  return [...new Set(paths)];
}

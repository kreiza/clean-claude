import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { parseFrontmatter } from "./frontmatter.mjs";
import { matchGlob, toPosix, walkFiles } from "./glob.mjs";
import { parseRange, isIsoDate, UPSTREAM_SCHEMES } from "./freshness.mjs";

export const LAYERS = ["universal", "domain", "technology", "area"];
const KINDS = ["language", "framework", "library"];
const REQUIRED_HEADINGS = {
  universal: ["Principles", "When not to"],
  domain: ["Priorities", "Relax", "LLM anti-patterns"],
  technology: ["Idioms", "LLM anti-patterns", "When not to", "Checks"],
  area: ["Review brief", "Sensitive paths"],
};
const MAX_LINES = 150;

const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);

function mdFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...mdFiles(p));
    else if (e.isFile() && e.name.endsWith(".md")) out.push(p);
  }
  return out.sort();
}

export function loadPacks(dir) {
  if (!existsSync(dir)) return [];
  return mdFiles(dir).map((file) => {
    const text = readFileSync(file, "utf8");
    const path = toPosix(relative(dir, file));
    let parsed;
    try {
      parsed = parseFrontmatter(text);
    } catch (e) {
      return { id: "", layer: "", extends: [], summary: "", detect: { files: [], contains: [], paths: [] }, path, body: text, lines: 0, parseError: e.message };
    }
    const { data, body } = parsed;
    const d = data.detect && typeof data.detect === "object" ? data.detect : {};
    return {
      id: data.id ?? "",
      layer: data.layer ?? "",
      kind: data.kind,
      extends: list(data.extends),
      versions: data.versions,
      upstream: data.upstream,
      checked: data.checked,
      applies: data.applies,
      summary: data.summary ?? "",
      detect: { files: list(d.files), contains: list(d.contains), paths: list(d.paths) },
      path,
      body,
      lines: text.replace(/\n$/, "").split("\n").length,
    };
  });
}

function validUpstream(u) {
  const m = typeof u === "string" && u.match(/^([a-z]+):(\S+)$/);
  if (!m || !UPSTREAM_SCHEMES.includes(m[1])) return false;
  return m[1] !== "maven" || /^[^:]+:[^:]+$/.test(m[2]);
}

const DAY = 86_400_000;

export function validatePacks(packs, { now = new Date() } = {}) {
  // one day of slack so a pack checked "today" east of UTC is not flagged
  const latestChecked = new Date(now.getTime() + DAY).toISOString().slice(0, 10);
  const errors = [];
  const ids = new Set(packs.map((p) => p.id));
  const seen = new Set();
  for (const p of packs) {
    const err = (m) => errors.push(`${p.path}: ${m}`);
    if (p.parseError) {
      err(p.parseError);
      continue;
    }
    const stem = p.path.split("/").pop().replace(/\.md$/, "");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id)) err(`id "${p.id}" must be kebab-case`);
    if (p.id !== stem) err(`id must equal file name ("${p.id}" vs "${stem}")`);
    if (seen.has(p.id)) err(`duplicate id "${p.id}"`);
    seen.add(p.id);
    if (!LAYERS.includes(p.layer)) err(`layer must be one of ${LAYERS.join(", ")}`);
    if (!p.summary) err("missing summary");
    if (p.layer === "technology") {
      if (!KINDS.includes(p.kind)) err(`kind must be one of ${KINDS.join(", ")}`);
      if (!p.versions) err("missing versions");
      else {
        try {
          parseRange(p.versions);
        } catch (e) {
          err(`versions: ${e.message}`);
        }
      }
      if (!p.upstream) err("missing upstream");
      else if (!validUpstream(p.upstream)) err(`upstream "${p.upstream}" must be one of ${UPSTREAM_SCHEMES.map((s) => `${s}:`).join(", ")} followed by a name (maven:<group>:<artifact>)`);
      if (!p.checked) err("missing checked");
      else if (!isIsoDate(p.checked)) err(`checked "${p.checked}" must be a real date YYYY-MM-DD`);
      else if (p.checked > latestChecked) err(`checked "${p.checked}" is in the future`);
      if (p.kind === "framework" && p.extends.length === 0) err("framework pack needs non-empty extends");
    } else {
      for (const key of ["upstream", "checked", "versions"]) if (p[key] !== undefined) err(`${key} is only allowed on technology packs`);
    }
    if (p.applies !== undefined) {
      if (p.layer !== "technology" && p.layer !== "domain") err("applies is only allowed on technology and domain packs (areas use ## Sensitive paths)");
      else if (!Array.isArray(p.applies) || p.applies.length === 0) err("applies must be a non-empty inline list of globs");
      else if (!p.applies.every((g) => typeof g === "string" && g.trim() !== "")) err("applies items must be non-empty strings");
    }
    for (const x of p.extends) if (!ids.has(x)) err(`extends unknown pack "${x}"`);
    const headings = new Set([...p.body.matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1]));
    for (const h of REQUIRED_HEADINGS[p.layer] ?? []) if (!headings.has(h)) err(`missing section "${h}"`);
    if (p.lines > MAX_LINES) err(`exceeds ${MAX_LINES} lines (${p.lines})`);
  }
  return errors;
}

function depthOf(p, byId, seen = new Set()) {
  if (!p.extends.length || seen.has(p.id)) return 0;
  seen.add(p.id);
  return 1 + Math.max(...p.extends.map((x) => (byId.get(x) ? depthOf(byId.get(x), byId, new Set(seen)) : 0)));
}

function sortPacks(packs, all) {
  const byId = new Map(all.map((p) => [p.id, p]));
  const key = (p) => [LAYERS.indexOf(p.layer), depthOf(p, byId)];
  return [...packs].sort((a, b) => {
    const [la, da] = key(a);
    const [lb, db] = key(b);
    return la - lb || da - db || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}

export function composeOrder(packs, ids) {
  const byId = new Map(packs.map((p) => [p.id, p]));
  const want = new Set();
  const add = (id) => {
    const p = byId.get(id);
    if (!p || want.has(id)) return;
    want.add(id);
    p.extends.forEach(add);
  };
  ids.forEach(add);
  return sortPacks([...want].map((id) => byId.get(id)), packs);
}

export function detectPacks(root, packs) {
  const shallow = walkFiles(root, { maxDepth: 3 });
  let full = null;
  const contentCache = new Map();
  const read = (f) => {
    if (!contentCache.has(f)) {
      try {
        contentCache.set(f, readFileSync(join(root, f), "utf8").toLowerCase());
      } catch {
        contentCache.set(f, "");
      }
    }
    return contentCache.get(f);
  };
  const matched = [];
  for (const p of packs) {
    if (p.layer === "universal") {
      matched.push({ p, suggested: false });
      continue;
    }
    const { files, contains, paths } = p.detect;
    let hit = false;
    if (files.length) {
      hit = shallow.some(
        (f) => files.some((g) => matchGlob(f, g)) && (!contains.length || contains.some((c) => read(f).includes(c.toLowerCase()))),
      );
    }
    if (!hit && paths.length) {
      full ??= walkFiles(root);
      hit = full.some((f) => paths.some((g) => matchGlob(f, g)));
    }
    if (hit) matched.push({ p, suggested: p.layer === "domain" || p.layer === "area" });
  }
  const flag = new Map(matched.map(({ p, suggested }) => [p.id, suggested]));
  return sortPacks(matched.map((m) => m.p), packs).map((p) => ({
    id: p.id,
    layer: p.layer,
    path: p.path,
    suggested: flag.get(p.id),
    ...(p.applies === undefined ? {} : { applies: p.applies }),
  }));
}

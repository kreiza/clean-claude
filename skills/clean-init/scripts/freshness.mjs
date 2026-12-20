// Pack freshness: does each technology pack's `versions` range cover the latest stable upstream
// release, and was it checked recently? Zero dependencies; `fetchImpl` is injectable for tests.
import { existsSync } from "node:fs";
import { loadPacks } from "./packs.mjs";

export const USER_AGENT = "clean-claude-pack-freshness";
export const UPSTREAM_SCHEMES = ["npm", "pypi", "maven", "nuget", "go", "crates", "endoflife"];

const COMPARATOR = /^(>=|>|<=|<|=)(\d+(?:\.\d+){0,2})$/;
const WILDCARD = /^(\d+)(?:\.(\d+))?\.x$/;
// Stable: numeric dot parts, optionally a Maven release qualifier. Build metadata (+...) is ignored.
const STABLE = /^v?(\d+(?:\.\d+)*)(?:\.(?:RELEASE|Final|GA))?$/i;

const triple = (s) => {
  const p = s.split(".").map(Number);
  return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];
};

function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

/** Parse a stable version to [major, minor, patch]; null for prereleases or junk. */
function parseVersion(v) {
  const m = String(v).trim().replace(/\+.*$/, "").match(STABLE);
  return m ? triple(m[1]) : null;
}

export function parseRange(range) {
  if (typeof range !== "string" || range.trim() === "") throw new RangeError(`empty version range`);
  return range.split("||").map((group) => {
    const tokens = group.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) throw new RangeError(`empty group in version range "${range}"`);
    return tokens.flatMap((t) => {
      let m = t.match(COMPARATOR);
      if (m) return [{ op: m[1], version: triple(m[2]) }];
      m = t.match(WILDCARD);
      if (m) {
        const major = Number(m[1]);
        if (m[2] === undefined) return [{ op: ">=", version: [major, 0, 0] }, { op: "<", version: [major + 1, 0, 0] }];
        const minor = Number(m[2]);
        return [{ op: ">=", version: [major, minor, 0] }, { op: "<", version: [major, minor + 1, 0] }];
      }
      throw new RangeError(`unsupported comparator "${t}" in version range "${range}"`);
    });
  });
}

const OPS = { ">=": (c) => c >= 0, ">": (c) => c > 0, "<=": (c) => c <= 0, "<": (c) => c < 0, "=": (c) => c === 0 };

export function satisfies(version, range) {
  const groups = parseRange(range);
  const v = parseVersion(version);
  if (!v) return false;
  return groups.some((g) => g.every(({ op, version: r }) => OPS[op](cmp(v, r))));
}

function newestStable(versions) {
  let best = null;
  let bestV = null;
  for (const s of versions) {
    const v = parseVersion(s);
    if (v && (!bestV || cmp(v, bestV) > 0)) [best, bestV] = [s, v];
  }
  if (!best) throw new Error("no stable release found");
  return best;
}

function requireStable(v, upstream) {
  if (!v || !parseVersion(v)) throw new Error(`${upstream}: no stable release (got ${JSON.stringify(v ?? null)})`);
  return String(v).replace(/^v/, "");
}

// Go module proxy case-encoding: each uppercase letter becomes "!" + lowercase.
const goEscape = (mod) => mod.replace(/[A-Z]/g, (c) => `!${c.toLowerCase()}`);

async function get(fetchImpl, url, as = "json") {
  const res = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return as === "text" ? res.text() : res.json();
}

export async function latestVersion(upstream, fetchImpl = fetch) {
  const i = String(upstream).indexOf(":");
  const scheme = i > 0 ? upstream.slice(0, i) : "";
  const name = i > 0 ? upstream.slice(i + 1) : "";
  if (!UPSTREAM_SCHEMES.includes(scheme) || !name) throw new Error(`unknown upstream "${upstream}"`);
  switch (scheme) {
    case "npm":
      return requireStable((await get(fetchImpl, `https://registry.npmjs.org/${name}/latest`)).version, upstream);
    case "pypi":
      return requireStable((await get(fetchImpl, `https://pypi.org/pypi/${encodeURIComponent(name)}/json`)).info?.version, upstream);
    case "maven": {
      // search.maven.org's Solr index lags months behind; the repository metadata is authoritative.
      const [group, artifact] = name.split(":");
      if (!group || !artifact) throw new Error(`unknown upstream "${upstream}": expected maven:<group>:<artifact>`);
      const xml = await get(fetchImpl, `https://repo1.maven.org/maven2/${group.replaceAll(".", "/")}/${artifact}/maven-metadata.xml`, "text");
      return newestStable([...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1].trim()));
    }
    case "nuget": {
      const data = await get(fetchImpl, `https://api.nuget.org/v3-flatcontainer/${name.toLowerCase()}/index.json`);
      return newestStable(data.versions ?? []);
    }
    case "go":
      return requireStable((await get(fetchImpl, `https://proxy.golang.org/${goEscape(name)}/@latest`)).Version, upstream);
    case "crates":
      return requireStable((await get(fetchImpl, `https://crates.io/api/v1/crates/${encodeURIComponent(name)}`)).crate?.max_stable_version, upstream);
    case "endoflife": {
      const cycles = await get(fetchImpl, `https://endoflife.date/api/${encodeURIComponent(name)}.json`);
      return newestStable((Array.isArray(cycles) ? cycles : []).map((c) => c.latest).filter((v) => typeof v === "string"));
    }
  }
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const DAY = 86_400_000;

export async function checkFreshness(packs, { now = new Date(), maxAgeDays = 180, fetchImpl = fetch } = {}) {
  const tech = packs.filter((p) => p.layer === "technology");
  return Promise.all(
    tech.map(async (p) => {
      const r = { id: p.id, upstream: p.upstream ?? null, range: p.versions ?? null, latest: null, covered: null, checked: p.checked ?? null, ageDays: null, stale: false, error: null };
      if (isIsoDate(p.checked)) {
        r.ageDays = Math.floor((now.getTime() - Date.parse(`${p.checked}T00:00:00Z`)) / DAY);
        r.stale = r.ageDays > maxAgeDays;
      } else {
        r.error = `invalid checked date ${JSON.stringify(p.checked ?? null)}`;
      }
      try {
        if (!p.upstream) throw new Error("missing upstream");
        r.latest = await latestVersion(p.upstream, fetchImpl);
        r.covered = satisfies(r.latest, p.versions);
      } catch (e) {
        r.error = r.error ? `${r.error}; ${e.message}` : e.message;
      }
      return r;
    }),
  );
}

const statusOf = (r) => (r.covered === false ? "OUTDATED" : r.stale ? "STALE" : r.error ? "ERROR" : "OK");

function line(r) {
  const parts = [r.status.padEnd(8), r.id.padEnd(16), String(r.upstream ?? "-").padEnd(28)];
  if (r.latest) parts.push(`latest ${r.latest} ${r.covered ? "in" : "NOT in"} "${r.range}"`);
  parts.push(`checked ${r.checked ?? "-"}${r.ageDays === null ? "" : ` (${r.ageDays}d${r.stale ? ", too old" : ""})`}`);
  if (r.error) parts.push(`error: ${r.error}`);
  return parts.join("  ").trimEnd();
}

export async function runFreshness({ packsDir, maxAgeDays = 180, json = false, fetchImpl = fetch, now = new Date() }) {
  if (!existsSync(packsDir)) return { code: 2, report: `no such directory: ${packsDir}` };
  const results = (await checkFreshness(loadPacks(packsDir), { now, maxAgeDays, fetchImpl })).map((r) => ({ ...r, status: statusOf(r) }));
  const flagged = results.some((r) => r.covered === false || r.stale);
  const code = flagged ? 1 : results.some((r) => r.error) ? 2 : 0;
  const report = json ? JSON.stringify({ maxAgeDays, packs: results }, null, 2) : results.map(line).join("\n");
  return { code, report };
}

// Registry data goes into a public issue: keep version strings to version characters and errors to one plain line.
const cleanVersion = (v) => String(v ?? "").replace(/[^0-9A-Za-z.+-]/g, "");
const cleanError = (e) => String(e ?? "").replace(/\s+/g, " ").replace(/[^\w .:/()"',=+-]/g, "").slice(0, 200).trim();

/** Markdown body of the weekly pack-freshness issue, from runFreshness's --json output. */
export function renderIssue({ packs, maxAgeDays }) {
  const out = ["Packs that need a refresh (from the weekly `npm run check-freshness`).", ""];
  const section = (title, items, fmt) => {
    if (!items.length) return;
    out.push(title, "");
    for (const p of items) out.push(fmt(p));
    out.push("");
  };
  section("## OUTDATED: latest stable release is outside `versions`", packs.filter((p) => p.covered === false), (p) => `- \`${p.id}\` (${p.upstream}): latest ${cleanVersion(p.latest)}, range \`${p.range}\``);
  section(`## STALE: \`checked\` is older than ${maxAgeDays} days`, packs.filter((p) => p.stale), (p) => `- \`${p.id}\`: checked ${p.checked} (${p.ageDays} days ago)`);
  section("## ERROR: registry lookup failed", packs.filter((p) => p.error), (p) => `- \`${p.id}\` (${p.upstream ?? "-"}): ${cleanError(p.error)}`);
  out.push('To refresh a pack: re-verify it against the upstream docs, update its content and `versions`, and bump `checked`. See README, "Keeping packs current".');
  return out.join("\n") + "\n";
}

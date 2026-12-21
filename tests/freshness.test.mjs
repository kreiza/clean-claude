import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseRange,
  satisfies,
  latestVersion,
  checkFreshness,
  runFreshness,
  renderIssue,
} from "../plugins/housekeeper/skills/clean-init/scripts/freshness.mjs";

// Stub fetch: maps URL -> JSON body (object) or text body (string). Unknown URLs get 404.
function stubFetch(map, calls = []) {
  return async (url, init = {}) => {
    calls.push({ url, init });
    if (!(url in map)) return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    const body = map[url];
    if (body instanceof Error) throw body;
    return {
      ok: true,
      status: 200,
      json: async () => (typeof body === "string" ? JSON.parse(body) : body),
      text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    };
  };
}

test("satisfies", () => {
  assert.equal(satisfies("0.115.2", ">=0.100 <1.0"), true);
  assert.equal(satisfies("1.0.0", ">=0.100 <1.0"), false);
  assert.equal(satisfies("3.13", ">=3.10"), true);
  assert.equal(satisfies("5.2.1", "5.x"), true);
  assert.equal(satisfies("6.0", "4.x || 5.x"), false);
  assert.equal(satisfies("2.0.0-rc1", ">=1.0"), false);
});

test("satisfies: other prerelease markers and stable Maven qualifiers", () => {
  assert.equal(satisfies("6.0.0.M1", ">=1.0"), false);
  assert.equal(satisfies("10.0.0-preview.1", ">=1.0"), false);
  assert.equal(satisfies("2.0.0-beta", ">=1.0"), false);
  assert.equal(satisfies("7.2.0.Final", "7.x"), true);
  assert.equal(satisfies("27.0.1.1+4", ">=21"), true);
  assert.equal(satisfies("1.2.3", "=1.2.3"), true);
  assert.equal(satisfies("1.2.4", "1.2.x"), true);
  assert.equal(satisfies("1.3.0", "1.2.x"), false);
});

test("parseRange rejects unsupported syntax", () => {
  assert.throws(() => parseRange("^1.2"), RangeError);
  assert.throws(() => parseRange("latest"), RangeError);
  assert.throws(() => parseRange(""), RangeError);
  assert.throws(() => parseRange(">=1 ||"), RangeError);
  assert.throws(() => parseRange(">=1.2.3.4"), RangeError);
});

test("parseRange shape", () => {
  assert.deepEqual(parseRange(">=0.100 <1.0"), [
    [
      { op: ">=", version: [0, 100, 0] },
      { op: "<", version: [1, 0, 0] },
    ],
  ]);
  assert.deepEqual(parseRange("4.x || 5.1.x"), [
    [
      { op: ">=", version: [4, 0, 0] },
      { op: "<", version: [5, 0, 0] },
    ],
    [
      { op: ">=", version: [5, 1, 0] },
      { op: "<", version: [5, 2, 0] },
    ],
  ]);
});

test("latestVersion npm", async () => {
  const f = stubFetch({ "https://registry.npmjs.org/next/latest": { version: "16.1.0" } });
  assert.equal(await latestVersion("npm:next", f), "16.1.0");
});

test("latestVersion nuget picks newest stable", async () => {
  const url = "https://api.nuget.org/v3-flatcontainer/microsoft.entityframeworkcore/index.json";
  assert.equal(
    await latestVersion("nuget:Microsoft.EntityFrameworkCore", stubFetch({ [url]: { versions: ["9.0.1", "10.0.0-preview.1", "10.0.0"] } })),
    "10.0.0",
  );
  assert.equal(
    await latestVersion("nuget:Microsoft.EntityFrameworkCore", stubFetch({ [url]: { versions: ["9.0.1", "10.0.0-rc.2"] } })),
    "9.0.1",
  );
});

test("latestVersion pypi", async () => {
  const f = stubFetch({ "https://pypi.org/pypi/fastapi/json": { info: { version: "0.128.0" } } });
  assert.equal(await latestVersion("pypi:fastapi", f), "0.128.0");
});

test("latestVersion maven reads maven-metadata.xml and skips prereleases", async () => {
  const xml = `<?xml version="1.0"?><metadata><groupId>org.hibernate.orm</groupId><artifactId>hibernate-core</artifactId>
<versioning><latest>8.0.0.CR3</latest><release>8.0.0.CR3</release><versions>
<version>7.1.4.Final</version><version>7.2.1.Final</version><version>7.10.0.Final</version><version>8.0.0.Beta1</version><version>8.0.0.CR3</version>
</versions></versioning></metadata>`;
  const f = stubFetch({ "https://repo1.maven.org/maven2/org/hibernate/orm/hibernate-core/maven-metadata.xml": xml });
  assert.equal(await latestVersion("maven:org.hibernate.orm:hibernate-core", f), "7.10.0.Final");
});

test("latestVersion go case-encodes the module path", async () => {
  const calls = [];
  const f = stubFetch({ "https://proxy.golang.org/github.com/!azure/x/@latest": { Version: "v1.4.2" } }, calls);
  assert.equal(await latestVersion("go:github.com/Azure/x", f), "1.4.2");
  assert.equal(calls[0].url, "https://proxy.golang.org/github.com/!azure/x/@latest");
});

test("latestVersion crates sends the generic User-Agent", async () => {
  const calls = [];
  const f = stubFetch({ "https://crates.io/api/v1/crates/serde": { crate: { max_stable_version: "1.0.230", max_version: "1.1.0-rc.1" } } }, calls);
  assert.equal(await latestVersion("crates:serde", f), "1.0.230");
  assert.equal(calls[0].init.headers["User-Agent"], "housekeeper-pack-freshness");
});

test("latestVersion endoflife takes the newest cycle's latest", async () => {
  const f = stubFetch({
    "https://endoflife.date/api/python.json": [
      { cycle: "3.15", latest: "3.15.3" },
      { cycle: "3.14", latest: "3.14.11" },
    ],
  });
  assert.equal(await latestVersion("endoflife:python", f), "3.15.3");
});

test("latestVersion rejects unknown schemes and HTTP errors", async () => {
  await assert.rejects(latestVersion("foo:bar", stubFetch({})), /unknown upstream/);
  await assert.rejects(latestVersion("npm:nope", stubFetch({})), /404/);
});

const NOW = new Date("2026-12-20T00:00:00Z");
const PYPI = (p) => `https://pypi.org/pypi/${p}/json`;

test("checkFreshness reports covered, outdated, stale and errors", async () => {
  const packs = [
    { id: "ok", layer: "technology", upstream: "pypi:ok", versions: ">=2.0 <3.0", checked: "2026-12-01" },
    { id: "old-range", layer: "technology", upstream: "pypi:old", versions: ">=0.100 <1.0", checked: "2026-12-01" },
    { id: "stale", layer: "technology", upstream: "pypi:stale", versions: "5.x", checked: "2026-01-01" },
    { id: "broken", layer: "technology", upstream: "pypi:broken", versions: "1.x", checked: "2026-12-01" },
    { id: "domain-x", layer: "domain" },
  ];
  const f = stubFetch({
    [PYPI("ok")]: { info: { version: "2.12.5" } },
    [PYPI("old")]: { info: { version: "1.0.0" } },
    [PYPI("stale")]: { info: { version: "5.3.0" } },
    [PYPI("broken")]: new Error("network down"),
  });
  const res = await checkFreshness(packs, { now: NOW, fetchImpl: f });
  const by = Object.fromEntries(res.map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(by), ["ok", "old-range", "stale", "broken"]);
  assert.equal(by.ok.covered, true);
  assert.equal(by.ok.stale, false);
  assert.equal(by.ok.latest, "2.12.5");
  assert.equal(by.ok.ageDays, 19);
  assert.equal(by.ok.error, null);
  assert.equal(by["old-range"].covered, false);
  assert.equal(by.stale.stale, true);
  assert.equal(by.stale.ageDays, 353);
  assert.match(by.broken.error, /network down/);
  assert.equal(by.broken.latest, null);
});

test("checkFreshness honours maxAgeDays", async () => {
  const packs = [{ id: "a", layer: "technology", upstream: "pypi:ok", versions: ">=2.0", checked: "2026-12-01" }];
  const f = stubFetch({ [PYPI("ok")]: { info: { version: "2.1" } } });
  const [r] = await checkFreshness(packs, { now: NOW, maxAgeDays: 10, fetchImpl: f });
  assert.equal(r.stale, true);
});

let dir;
const TECH = "## Idioms\nx\n## LLM anti-patterns\nx\n## When not to\nx\n## Checks\nx\n";
function writePack(d, id, upstream, versions, checked = "2026-12-01") {
  writeFileSync(
    join(d, `${id}.md`),
    `---\nid: ${id}\nlayer: technology\nkind: library\nversions: "${versions}"\nupstream: ${upstream}\nchecked: ${checked}\nsummary: s\n---\n${TECH}`,
  );
}
before(() => {
  dir = mkdtempSync(join(tmpdir(), "freshness-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

async function run(name, packs, map) {
  const d = mkdtempSync(join(dir, `${name}-`));
  for (const p of packs) writePack(d, ...p);
  return runFreshness({ packsDir: d, maxAgeDays: 180, json: false, fetchImpl: stubFetch(map), now: NOW });
}

test("runFreshness exit codes", async () => {
  const ok = await run("ok", [["a", "pypi:a", ">=2.0 <3.0"]], { [PYPI("a")]: { info: { version: "2.5.0" } } });
  assert.equal(ok.code, 0);
  assert.match(ok.report, /^OK\s+a\b/m);

  const outdated = await run(
    "outdated",
    [
      ["a", "pypi:a", ">=2.0 <3.0"],
      ["b", "pypi:b", ">=0.100 <1.0"],
    ],
    { [PYPI("a")]: { info: { version: "2.5.0" } }, [PYPI("b")]: { info: { version: "1.0.0" } } },
  );
  assert.equal(outdated.code, 1);
  assert.match(outdated.report, /^OUTDATED\s+b\b/m);

  const stale = await run("stale", [["a", "pypi:a", ">=2.0", "2026-01-01"]], { [PYPI("a")]: { info: { version: "2.5.0" } } });
  assert.equal(stale.code, 1);
  assert.match(stale.report, /^STALE\s+a\b/m);

  const err = await run("err", [["a", "pypi:a", ">=2.0"]], {});
  assert.equal(err.code, 2);
  assert.match(err.report, /^ERROR\s+a\b/m);
});

test("runFreshness --json emits parseable results with status", async () => {
  const d = mkdtempSync(join(dir, "json-"));
  writePack(d, "a", "pypi:a", ">=0.100 <1.0");
  const { code, report } = await runFreshness({
    packsDir: d,
    json: true,
    fetchImpl: stubFetch({ [PYPI("a")]: { info: { version: "1.0.0" } } }),
    now: NOW,
  });
  assert.equal(code, 1);
  const parsed = JSON.parse(report);
  assert.equal(parsed.packs[0].id, "a");
  assert.equal(parsed.packs[0].status, "OUTDATED");
  assert.equal(parsed.packs[0].range, ">=0.100 <1.0");
});

test("runFreshness on a missing directory returns 2", async () => {
  const r = await runFreshness({ packsDir: join(dir, "nope"), fetchImpl: stubFetch({}), now: NOW });
  assert.equal(r.code, 2);
});

// ---- final review fixes (F1, F2, F9) ----
test("F1/F9: renderIssue lists OUTDATED, STALE and ERROR packs and sanitizes latest", () => {
  const packs = [
    { id: "react", upstream: "npm:react", range: "19.x", latest: "20.0.0+`<img src=x>`", covered: false, stale: false, error: null },
    { id: "vue", upstream: "npm:vue", range: "3.x", latest: "3.5.0", covered: true, stale: true, checked: "2026-01-01", ageDays: 353, error: null },
    { id: "go-http", upstream: "go:github.com/go-chi/chi/v5", range: "5.x", latest: null, covered: null, stale: false, error: "https://proxy.golang.org/x: HTTP 503\n`@everyone`" },
    { id: "ok", upstream: "npm:ok", range: "1.x", latest: "1.0.0", covered: true, stale: false, error: null },
  ];
  const body = renderIssue({ packs, maxAgeDays: 180 });
  assert.match(body, /## OUTDATED[\s\S]*`react` \(npm:react\): latest 20\.0\.0\+imgsrcx, range `19\.x`/);
  assert.match(body, /## STALE[\s\S]*`vue`: checked 2026-01-01 \(353 days ago\)/);
  assert.match(body, /## ERROR: registry lookup failed[\s\S]*`go-http` \(go:github\.com\/go-chi\/chi\/v5\): /);
  assert.doesNotMatch(body, /<img|`@everyone`|\n`@/);
  assert.doesNotMatch(body, /`ok`/);
  assert.equal(body.split("\n").filter((l) => l.startsWith("- `go-http`")).length, 1, "error stays on one line");
});

test("F2: freshness CLI crash exits 2, not 1", async () => {
  const { main } = await import("../plugins/housekeeper/skills/clean-init/scripts/cli.mjs");
  const d = mkdtempSync(join(tmpdir(), "fresh-crash-"));
  const file = join(d, "not-a-dir");
  writeFileSync(file, "x");
  const errors = [];
  const orig = console.error;
  console.error = (m) => errors.push(String(m));
  try {
    assert.equal(await main(["freshness", file]), 2);
  } finally {
    console.error = orig;
    rmSync(d, { recursive: true });
  }
  assert.match(errors.join("\n"), /freshness: /);
});

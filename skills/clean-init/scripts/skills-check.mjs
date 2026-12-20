import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseFrontmatter } from "./frontmatter.mjs";

const MAX_DESCRIPTION = 1024;
const MAX_BODY_LINES = 300;

function brokenLinks(body, skillDir) {
  const text = body.replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
  const broken = [];
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1].split("#")[0];
    if (!target || /^([a-z][a-z0-9+.-]*:|\/)/i.test(target)) continue;
    if (!existsSync(join(skillDir, target))) broken.push(m[1]);
  }
  return broken;
}

export function validateSkills(skillsDir) {
  const errors = [];
  const entries = readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const e of entries) {
    const skillDir = join(skillsDir, e.name);
    const file = join(skillDir, "SKILL.md");
    if (!existsSync(file)) continue;
    const err = (m) => errors.push(`${e.name}/SKILL.md: ${m}`);
    let parsed;
    try {
      parsed = parseFrontmatter(readFileSync(file, "utf8"));
    } catch (x) {
      err(x.message);
      continue;
    }
    const { data, body } = parsed;
    if (data.name !== e.name) err(`name must equal directory name ("${data.name ?? ""}" vs "${e.name}")`);
    const d = typeof data.description === "string" ? data.description : "";
    if (!d.startsWith("Use when")) err('description must start with "Use when"');
    if (d.length > MAX_DESCRIPTION) err(`description exceeds ${MAX_DESCRIPTION} characters (${d.length})`);
    const lines = body.replace(/\n$/, "").split("\n").length;
    if (lines > MAX_BODY_LINES) err(`body exceeds ${MAX_BODY_LINES} lines (${lines})`);
    for (const l of brokenLinks(body, skillDir)) err(`broken link ${l}`);
  }
  return errors;
}

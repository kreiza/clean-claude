// Minimal frontmatter parser: `key: value`, `key: [a, b]`, and one nested map level (2-space indent).

function unquote(s) {
  s = s.trim();
  if (s.length >= 2 && ((s[0] === '"' && s.at(-1) === '"') || (s[0] === "'" && s.at(-1) === "'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function splitList(inner) {
  const items = [];
  let cur = "";
  let quote = null;
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ",") {
      items.push(cur);
      cur = "";
    } else cur += ch;
  }
  items.push(cur);
  return items.map(unquote).filter((s) => s !== "");
}

function parseValue(raw) {
  const v = raw.trim();
  if (v.startsWith("[") && v.endsWith("]")) return splitList(v.slice(1, -1));
  return unquote(v);
}

export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0].trim() !== "---") return { data: {}, body: text };
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (end === -1) throw new Error("unterminated frontmatter");
  const data = {};
  let nested = null;
  for (const line of lines.slice(1, end)) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    const m = line.match(/^(\s*)([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!m) continue;
    const [, indent, key, rest] = m;
    if (indent.length >= 2 && nested) {
      nested[key] = parseValue(rest);
    } else if (rest.trim() === "") {
      nested = data[key] = {};
    } else {
      nested = null;
      data[key] = parseValue(rest);
    }
  }
  return { data, body: lines.slice(end + 1).join("\n") };
}

// Renders assets/benchmark-{light,dark}.svg from the blind-judge totals in bench/results/REPORT.md.
// Run after a new benchmark round: node assets/make-chart.mjs
import { readFileSync, writeFileSync } from "node:fs";

const ROWS = [
  ["overall", "Overall"],
  ["reuse", "Reuses existing code"],
  ["fit", "Fits the project"],
  ["simplicity", "Simplicity"],
  ["readability", "Readability"],
  ["correctness", "Correctness"],
  ["tests", "Tests"],
];

const THEMES = {
  light: { text: "#1f2328", muted: "#59636e", grid: "#d1d9e0", with: "#0969da", without: "#bc4c00", tie: "#e6eaef", onBar: "#ffffff" },
  dark: { text: "#f0f6fc", muted: "#9198a1", grid: "#3d444d", with: "#4493f8", without: "#f0883e", tie: "#2f353d", onBar: "#0d1117" },
};

function totals(report) {
  const t = {};
  for (const line of report.split("\n")) {
    const m = line.match(/^\| (\w+) \| (\d+) \| (\d+) \| (\d+) \|$/);
    if (!m || !ROWS.some(([k]) => k === m[1])) continue;
    const r = (t[m[1]] ??= [0, 0, 0]);
    for (let i = 0; i < 3; i++) r[i] += Number(m[i + 2]);
  }
  return t;
}

function svg(t, c) {
  const W = 720, labelW = 190, barW = 440, rowH = 34, top = 56, barH = 20;
  const H = top + ROWS.length * rowH + 18;
  const font = `font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"`;
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Blind judge preferences, with and without housekeeper">`,
    `<g ${font} font-size="13">`,
    `<rect x="${labelW}" y="14" width="12" height="12" rx="2" fill="${c.with}"/><text x="${labelW + 18}" y="25" fill="${c.text}">with housekeeper</text>`,
    `<rect x="${labelW + 150}" y="14" width="12" height="12" rx="2" fill="${c.without}"/><text x="${labelW + 168}" y="25" fill="${c.text}">without</text>`,
    `<rect x="${labelW + 245}" y="14" width="12" height="12" rx="2" fill="${c.tie}" stroke="${c.grid}"/><text x="${labelW + 263}" y="25" fill="${c.muted}">tie</text>`,
  ];
  ROWS.forEach(([key, label], i) => {
    const [w, o, tie] = t[key];
    const n = w + o + tie;
    const y = top + i * rowH;
    const ww = (w / n) * barW, tw = (tie / n) * barW, ow = (o / n) * barW;
    const weight = key === "overall" ? ` font-weight="600"` : "";
    out.push(`<text x="${labelW - 12}" y="${y + 15}" text-anchor="end" fill="${c.text}"${weight}>${label}</text>`);
    out.push(`<rect x="${labelW}" y="${y}" width="${ww}" height="${barH}" fill="${c.with}"/>`);
    out.push(`<rect x="${labelW + ww}" y="${y}" width="${tw}" height="${barH}" fill="${c.tie}"/>`);
    out.push(`<rect x="${labelW + ww + tw}" y="${y}" width="${ow}" height="${barH}" fill="${c.without}"/>`);
    if (w) out.push(`<text x="${labelW + 6}" y="${y + 15}" fill="${c.onBar}" font-weight="600">${w}</text>`);
    if (o) out.push(`<text x="${labelW + barW - 6}" y="${y + 15}" text-anchor="end" fill="${c.onBar}" font-weight="600">${o}</text>`);
    out.push(`<text x="${labelW + barW + 10}" y="${y + 15}" fill="${c.muted}">${w}–${o}</text>`);
    if (key === "overall") out.push(`<line x1="${labelW}" x2="${labelW + barW}" y1="${y + rowH - 7}" y2="${y + rowH - 7}" stroke="${c.grid}"/>`);
  });
  out.push(`</g></svg>`);
  return out.join("\n") + "\n";
}

const t = totals(readFileSync(new URL("../bench/results/REPORT.md", import.meta.url), "utf8"));
for (const [name, c] of Object.entries(THEMES)) {
  writeFileSync(new URL(`./benchmark-${name}.svg`, import.meta.url), svg(t, c));
}
console.log(Object.fromEntries(ROWS.map(([k]) => [k, t[k].join("-")])));

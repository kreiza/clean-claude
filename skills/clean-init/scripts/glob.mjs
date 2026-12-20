import { readdirSync } from "node:fs";
import { join } from "node:path";

export const SKIP_DIRS = [".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", "target", ".clean-claude"];

export const toPosix = (p) => p.replace(/\\/g, "/");

export function globToRegExp(glob) {
  const g = toPosix(glob);
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") {
      if (g[i + 1] === "*") {
        if (g[i + 2] === "/") {
          re += "(?:.*/)?"; // zero or more segments
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export const matchGlob = (relPosixPath, glob) => globToRegExp(glob).test(relPosixPath);

// A file directly in root has depth 1.
export function walkFiles(root, { maxDepth = Infinity } = {}) {
  const out = [];
  const walk = (abs, rel, depth) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.includes(e.name) && depth < maxDepth) walk(join(abs, e.name), r, depth + 1);
      } else if (e.isFile() && depth <= maxDepth) out.push(r);
    }
  };
  walk(root, "", 1);
  return out.sort();
}

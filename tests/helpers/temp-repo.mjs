import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPacks, detectPacks } from "../../plugins/housekeeper/skills/clean-init/scripts/packs.mjs";

const packsDir = fileURLToPath(new URL("../../plugins/housekeeper/skills/clean-init/packs/", import.meta.url));

export function withRepo(files, fn) {
  const root = mkdtempSync(join(tmpdir(), "cc-repo-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const abs = join(root, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content);
    }
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export function detect(files) {
  let result;
  withRepo(files, (root) => {
    result = detectPacks(root, loadPacks(packsDir));
  });
  return result;
}

export function detectIds(files) {
  return detect(files).map((d) => d.id);
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFrontmatter } from "../plugins/housekeeper/skills/clean-init/scripts/frontmatter.mjs";

test("parses scalars, lists and nested detect block", () => {
  const { data, body } = parseFrontmatter(
    `---\nid: python\nsummary: "A: b"\nextends: [a, b]\ndetect:\n  files: [pyproject.toml, "requirements*.txt"]\n  contains: [fastapi]\n---\n## Idioms\n`,
  );
  assert.equal(data.id, "python");
  assert.equal(data.summary, "A: b");
  assert.deepEqual(data.extends, ["a", "b"]);
  assert.deepEqual(data.detect.files, ["pyproject.toml", "requirements*.txt"]);
  assert.deepEqual(data.detect.contains, ["fastapi"]);
  assert.equal(body, "## Idioms\n");
});

test("no frontmatter returns empty data", () => {
  assert.deepEqual(parseFrontmatter("# hi\n"), { data: {}, body: "# hi\n" });
});

test("unterminated frontmatter throws", () => {
  assert.throws(() => parseFrontmatter("---\nid: x\n"), /unterminated/);
});

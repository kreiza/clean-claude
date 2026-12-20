import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

test('plugin manifest parses and is named clean-claude', () => {
  const plugin = readJson('.claude-plugin/plugin.json');
  assert.equal(plugin.name, 'clean-claude');
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
});

test('marketplace lists the plugin', () => {
  const marketplace = readJson('.claude-plugin/marketplace.json');
  assert.ok(marketplace.plugins.some((p) => p.name === 'clean-claude' && p.source === './'));
});

test('package.json has no dependencies and targets node >= 18', () => {
  const pkg = readJson('package.json');
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0);
  assert.ok(!pkg.devDependencies || Object.keys(pkg.devDependencies).length === 0);
  assert.equal(pkg.engines.node, '>=18');
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { violations } = require('./check_doc_credentials');

test('reports documentation paths containing either seed default and allows variable names', () => {
  const contents = {
    'scripts/seed_editor_qa.js': "const PASSWORD = process.env.QA_SEED_PASSWORD || 'editor-fixture-only';",
    'scripts/seed_wiki_qa.js': 'const PASSWORD = process.env.QA_WIKI_PASSWORD || "wiki-fixture-only";',
    'AGENTS.md': 'Set QA_SEED_PASSWORD locally.',
    'plugins/noeis/skills/test/SKILL.md': 'Use editor-fixture-only to sign in.',
    '.cursorrules': 'Use wiki-fixture-only to sign in.'
  };
  assert.deepEqual(violations(Object.keys(contents), file => contents[file]), [
    'plugins/noeis/skills/test/SKILL.md', '.cursorrules'
  ]);
});

test('fails when the declared seed source can no longer be inspected', () => {
  assert.throws(() => violations([], () => 'const PASSWORD = makePassword();'), /Cannot read the QA seed password default/);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUiSettingsPayload } = require('./uiState');

test('keeps what hangs on the wall only when it is shaped like a picture', () => {
  const kept = (backdrop) => normalizeUiSettingsPayload({ backdrop }).backdrop;
  assert.equal(kept('coast/oil'), 'coast/oil');
  assert.equal(kept('great-wave'), 'great-wave');
  for (const junk of ['', 'Coast/oil', '../walls', 'a/b/c', null, 42, { $gt: '' }]) {
    assert.equal(kept(junk), '');
  }
});

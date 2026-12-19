const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUiSettingsPayload, buildUiSettingsResponse } = require('./uiState');

test('keeps what hangs on the wall only when it is shaped like a picture', () => {
  const kept = (backdrop) => normalizeUiSettingsPayload({ backdrop }).backdrop;
  assert.equal(kept('coast/oil'), 'coast/oil');
  assert.equal(kept('great-wave'), 'great-wave');
  for (const junk of ['', 'Coast/oil', '../walls', 'a/b/c', null, 42, { $gt: '' }]) {
    assert.equal(kept(junk), '');
  }
});

test('a reader who has saved nothing gets Omarchy with Winding road and saved settings stay', () => {
  assert.equal(buildUiSettingsResponse(null).theme, 'omarchy');
  assert.equal(buildUiSettingsResponse(null).backdrop, 'road/base');
  const wall = buildUiSettingsResponse({ theme: 'omarchy', backdrop: 'road/base' });
  assert.equal(wall.theme, 'omarchy');
  assert.equal(wall.backdrop, 'road/base');
  const saved = buildUiSettingsResponse({ theme: 'auto', backdrop: '' });
  assert.equal(saved.theme, 'auto');
  assert.equal(saved.backdrop, '');
  assert.equal(buildUiSettingsResponse({ theme: 'nord' }).backdrop, '');
  assert.equal(buildUiSettingsResponse({ theme: 'light' }).theme, 'light');
});

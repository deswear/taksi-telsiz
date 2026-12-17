const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync('public/index.html', 'utf8');
const app = fs.readFileSync('public/app.js', 'utf8');

test('language switcher is visible and covers static accessibility labels', () => {
  assert.match(html, /id="langTrBtn"/);
  assert.match(html, /id="langEnBtn"/);
  assert.match(html, /data-i18n-aria-label="languageLabel"/);
  assert.match(html, /data-i18n-aria-label="modeLabel"/);
  assert.match(html, /data-i18n-aria-label="shiftStatsLabel"/);
  assert.match(app, /document\.documentElement\.lang = state\.lang/);
});

test('language selection is constrained to EN/TR and persisted', () => {
  assert.match(app, /safeStorageGet\('taksi_lang', 'tr'\) === 'en' \? 'en' : 'tr'/);
  assert.match(app, /state\.lang = lang === 'en' \? 'en' : 'tr'/);
  assert.match(app, /safeStorageSet\('taksi_lang', state\.lang\)/);
  assert.match(app, /node\.setAttribute\('aria-label', t\(key\)\)/);
});

test('both dictionaries contain the static UI keys', () => {
  for (const key of ['pageTitle', 'brandName', 'languageLabel', 'modeLabel', 'mapLegendLabel', 'shiftStatsLabel', 'driverFlowLabel', 'driverStatusLabel', 'radioPresetsLabel', 'dispatcherFlowLabel', 'jobFiltersLabel']) {
    assert.equal((app.match(new RegExp(`${key}:`, 'g')) || []).length, 2, key);
  }
});

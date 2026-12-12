// Run against a local UI build without starting the development servers.
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: '.',
  testMatch: '**/instinct.browser.js',
  outputDir: '../../tmp/instinct-playwright',
  reporter: 'list',
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:43837',
    browserName: 'chromium',
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    actionTimeout: 6000
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1728, height: 1050 } } },
    { name: 'tablet', use: { viewport: { width: 1366, height: 900 } } },
    { name: 'phone', use: { viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true } }
  ]
});

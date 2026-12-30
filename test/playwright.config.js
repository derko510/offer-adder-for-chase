const { defineConfig } = require('@playwright/test');
const path = require('path');

module.exports = defineConfig({
  testDir: './tests',
  outputDir: './.results', // wiped on every run, so screenshots live in ./output instead
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1, // one browser at a time keeps the timing test honest
  retries: 0,
  reporter: [['list']],
  use: { headless: true },
  projects: [
    { name: 'harness', testMatch: 'harness.spec.js' },
    {
      name: 'extension',
      testMatch: 'contract.spec.js',
      use: {
        extensionPath: process.env.EXTENSION_PATH || path.resolve(__dirname, '../extension'),
        shots: path.join(__dirname, 'output'),
      },
    },
    {
      name: 'stub',
      testMatch: 'contract.spec.js',
      use: {
        extensionPath: path.join(__dirname, 'fixtures/stub-extension'),
        shots: path.join(__dirname, 'output/stub'),
      },
    },
  ],
});

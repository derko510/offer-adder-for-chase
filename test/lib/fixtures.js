const base = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MockChase, DASHBOARD_URL } = require('./mock-chase');

const { expect } = base;

/** Locators and actions for the UI contract. Playwright CSS pierces the open shadow root. */
class Ui {
  constructor(page, mock) {
    this.page = page;
    this.mock = mock;
  }

  ac(name, extra = '') { return this.page.locator(`offer-adder-for-chase [data-ac="${name}"]${extra}`); }
  card(id) { return this.ac('card', `[data-card="${id}"]`); }
  row(offerId) { return this.ac('row', `[data-offer="${offerId}"]`); }
  tick(offerId) { return this.row(offerId).locator('[data-ac="row-check"]').click(); }
  rowIds() { return this.ac('row').evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.dataset.offer)); }
  async status() { return (await this.ac('status').allInnerTexts()).join(' ').replace(/\s+/g, ' ').trim(); }

  /** Everything on screen meant as a message: the status line plus any alert or status region. */
  async messages() {
    const texts = await this.page.locator('offer-adder-for-chase').locator('[data-ac="status"], [role="status"], [role="alert"]').filter({ visible: true }).allInnerTexts();
    return texts.join(' ').replace(/\s+/g, ' ').trim();
  }

  async open() {
    await this.ac('launcher-open').click();
    await expect(this.ac('panel')).toBeVisible();
  }

  /**
   * All requests answered, nothing new for `quiet` ms, and no Stop button on screen.
   * `quiet` must stay above the extension's longest pause between requests (1200 ms before a retry).
   */
  async settled({ quiet = 2000, timeout = 45_000 } = {}) {
    await expect.poll(async () => {
      const busy = this.mock.inFlight > 0 || Date.now() - this.mock.lastActivity < quiet;
      return !busy && !(await this.ac('stop').first().isVisible());
    }, { timeout, intervals: [100], message: 'extension should finish and hide Stop' }).toBe(true);
  }

  /** Waits for the first add request, then for everything to finish. */
  async addsDone(options) {
    await expect.poll(() => this.mock.adds.length, { message: 'adds should start', intervals: [20] }).toBeGreaterThan(0);
    await this.settled(options);
  }
}

const test = base.test.extend({
  extensionPath: ['', { option: true }],
  shots: ['', { option: true }],

  /** boot(mockConfig, { viewport, goto }) => { page, mock, ui, context, errors } */
  boot: async ({ extensionPath, shots, headless }, use, testInfo) => {
    const manifest = path.join(extensionPath, 'manifest.json');
    testInfo.skip(!fs.existsSync(manifest), `No extension yet: ${manifest} is missing`);
    const cleanup = [];
    const booted = [];

    await use(async (config = {}, { viewport = { width: 1440, height: 900 }, goto = true } = {}) => {
      let ext = extensionPath;
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aco-profile-')); // outside OneDrive
      if (process.env.STUB_BUG && testInfo.project.name === 'stub') {
        // See scripts/prove.js: a copy of the stub with one deliberate bug.
        ext = path.join(profile, 'buggy-stub');
        fs.cpSync(extensionPath, ext, { recursive: true });
        fs.writeFileSync(path.join(ext, 'bug.js'), `globalThis.STUB_BUG = ${JSON.stringify(process.env.STUB_BUG)};`);
      }
      const context = await base.chromium.launchPersistentContext(path.join(profile, 'data'), {
        channel: 'chromium', // full Chromium. The headless shell silently ignores extensions.
        headless,
        viewport,
        args: [
          `--disable-extensions-except=${ext}`,
          `--load-extension=${ext}`,
          // Fail closed: anything that slips past routing hits a dead local port, never Chase.
          '--host-resolver-rules=MAP *.chase.com 127.0.0.1:9, MAP chase.com 127.0.0.1:9',
        ],
      });
      cleanup.push(async () => {
        await context.close();
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      });
      const mock = new MockChase(config);
      await mock.install(context);
      const page = context.pages()[0] || (await context.newPage());
      const errors = [];
      const dialogs = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
      const ui = new Ui(page, mock);
      booted.push({ mock, errors });
      if (goto) await page.goto(DASHBOARD_URL);
      const shot = (name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
      return { page, mock, ui, context, errors, dialogs, shot };
    });

    for (const { mock, errors } of booted) {
      await testInfo.attach('mock-stats', { body: JSON.stringify(mock.stats(), null, 2), contentType: 'application/json' });
      if (testInfo.status !== testInfo.expectedStatus) console.log('    mock stats:', JSON.stringify(mock.stats()));
      expect.soft(mock.unmatched, 'chase.com requests the mock does not know (they were aborted)').toEqual([]);
      expect.soft(errors, 'uncaught errors in the page or content script').toEqual([]);
    }
    for (const fn of cleanup) await fn();
  },
});

module.exports = { test, expect, DASHBOARD_URL };

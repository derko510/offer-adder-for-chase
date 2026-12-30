// Runs the extension in the installed Firefox (fresh temporary profile) against the fake Chase.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { Builder, By } = require('selenium-webdriver');
const firefox = require('selenium-webdriver/firefox');
const { MockChase, DASHBOARD_URL } = require('../lib/mock-chase');
const { serve } = require('./mock-server');

const EXT = process.env.EXTENSION_PATH || path.resolve(__dirname, '../../dist/firefox');
const OUT = path.resolve(__dirname, '../output/firefox');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot(config, { phone = false } = {}) {
  const mock = new MockChase(config);
  const server = await serve(mock);
  const o = new firefox.Options();
  // A phone here is 390 CSS pixels wide at 2x, with a touch pointer and an Android user agent. It is still desktop Firefox.
  o.addArguments('-headless', '--width=1440', '--height=985');
  if (phone) {
    o.enableBidi();
    o.setPreference('ui.primaryPointerCapabilities', 1);
    o.setPreference('ui.allPointerCapabilities', 1);
    o.setPreference('general.useragent.override', 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0');
  }
  o.setAcceptInsecureCerts(true);
  for (const [k, v] of Object.entries({
    'network.proxy.type': 1, 'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': server.port,
    'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': server.port, 'network.proxy.no_proxies_on': '',
    'network.trr.mode': 5, 'extensions.webextensions.uuids': JSON.stringify({ 'offer-adder-for-chase@local': '11111111-2222-4333-8444-555555555555' }),
  })) o.setPreference(k, v);
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(o)
    .setFirefoxService(new firefox.ServiceBuilder().addArguments('--allow-system-access')).build();
  await driver.installAddon(EXT, true);
  if (phone) {
    const bidi = await driver.getBidi();
    const r = await bidi.send({ method: 'browsingContext.setViewport', params: { context: await driver.getWindowHandle(), viewport: { width: 390, height: 780 }, devicePixelRatio: 2 } });
    if (r.error) throw new Error(`setViewport: ${r.message}`);
  }
  const js = (body, ...args) => driver.executeScript(`const R=document.querySelector('offer-adder-for-chase')?.shadowRoot; const q=s=>R?.querySelector(s); ${body}`, ...args);
  const until = async (label, body, ms = 25000) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = await js(body);
      if (v) return v;
      if (Date.now() > end) throw new Error(`Timed out: ${label}`);
      await sleep(60);
    }
  };
  const click = async (sel) => {
    const host = await driver.findElement(By.css('offer-adder-for-chase'));
    await (await (await host.getShadowRoot()).findElement(By.css(sel))).click();
  };
  const shot = async (name) => fs.writeFileSync(path.join(OUT, `${name}.png`), await driver.takeScreenshot(), 'base64');
  return { mock, server, driver, js, until, click, shot, close: async () => { await driver.quit(); server.close(); } };
}
const launcher = `return q('[data-ac=launcher]') && !q('[data-ac=launcher]').hidden`;
const status = `return q('[data-ac=status]').textContent`;

const scenarios = {
  async 'add all: 6 cards x 100 offers'(t) {
    const f = await t.boot({ cards: 6, offersPerCard: 100, sharedOffers: 20 });
    await f.driver.get(DASHBOARD_URL);
    await f.until('launcher', launcher);
    assert.equal(f.mock.adds.length, 0, 'nothing is added before a click');
    const want = f.mock.addable();
    await f.shot('launcher');
    await f.click('[data-ac=launcher-open]');
    await f.until('rows', `return R.querySelectorAll('[data-ac=row]').length`);
    await sleep(400);
    assert.equal(await f.js(`return [...R.querySelectorAll('.card > .face:not(.every) > img')].filter(i => i.complete && i.naturalWidth).length`), 5, 'card pictures load');
    assert.equal(await f.js(`const w=q('.wallet'); return w.scrollWidth <= w.clientWidth`), true, 'all cards fit without scrolling');
    await f.shot('panel');
    await f.click('[data-ac=add]');
    await f.until('some adds', `return /Adding [1-9]\\d/.test(q('[data-ac=status]').textContent)`);
    await f.shot('adding');
    const text = await f.until('result', `const s=q('[data-ac=status]').textContent; return /^Added/.test(s) && s`);
    await f.shot('finished');
    assert.match(text, /^Added 600 offers in/);
    assert.deepEqual(f.mock.activated(), want);
    await f.click('[data-ac=view][data-view=added]');
    await f.until('added view', `return R.querySelectorAll('[data-ac=added-row]').length`);
    assert.equal(await f.js(`return [...R.querySelectorAll('[data-ac=added-row]')].reduce((n,r)=>n+r.querySelectorAll('.chip').length,0)`), 600, 'every add is listed on its card');
    assert.equal(await f.js(`return q('[data-ac=view][data-view=added]').textContent`), 'Added 600');
    await f.shot('added');
    assert.equal(f.mock.adds.length, 600, 'each offer is sent once');
    const add = f.server.headersSeen.find((r) => r.url.includes('customer-interaction'));
    assert.equal(add.headers.origin, 'https://secure.chase.com', 'adds look like they come from the Chase page');
    assert.equal(add.headers.cookie, undefined);
    assert.ok(f.server.headersSeen.every((r) => !JSON.stringify(r.headers).includes('moz-extension')), 'no extension address is sent');
    return `${text} Max in flight ${f.mock.maxInFlightAdds}.`;
  },
  async 'card scope, ticks, search, Escape, toolbar button'(t) {
    const f = await t.boot({ cards: 3, offersPerCard: 12, sharedOffers: 4, noDesign: 2, listLatency: 100, addLatency: 60, merchantNames: { 0: '<img src=x onerror=alert(1)>' } });
    await f.driver.get(DASHBOARD_URL);
    await f.until('launcher', launcher);
    // Click the real toolbar button.
    await f.driver.setContext(firefox.Context.CHROME);
    await f.driver.executeScript(`const ext = WebExtensionPolicy.getByID('offer-adder-for-chase@local').extension;
      ext.apiManager.global.browserActionFor(ext).action.dispatchClick(gBrowser.selectedTab, { button: 0, modifiers: [] });`);
    await f.driver.setContext(firefox.Context.CONTENT);
    await f.until('panel from toolbar', `return !q('.scrim').hidden`);
    assert.equal(await f.js(`return [...R.querySelectorAll('.merchant')].some(e=>e.textContent.startsWith('<img')) && !q('.merchant img')`), true);
    assert.match(await f.until('plain card picture', `return q('[data-card="${f.mock.card(2).id}"] img')?.src`), /digital-ui\/default\.png$/);
    const card = f.mock.card(1);
    await f.click(`[data-ac=card][data-card="${card.id}"]`);
    const id = await f.js(`return q('[data-ac=row]').dataset.offer`);
    await f.click('[data-ac=row-check]');
    await f.click('[data-ac=add]');
    await f.until('result', `return /^Added 1 offer in/.test(q('[data-ac=status]').textContent)`);
    assert.deepEqual(f.mock.activated(), [`${card.id}|${id}`]);
    const host = await f.driver.findElement(By.css('offer-adder-for-chase'));
    const box = await (await host.getShadowRoot()).findElement(By.css('[data-ac=search]'));
    await box.sendKeys('zzzz');
    await f.until('no match', `return /No offers match/.test(q('.list').textContent)`);
    await box.sendKeys('\uE00C');
    await f.until('closed', `return q('.scrim').hidden`);
  },
  async 'auto-add on reload, only while on'(t) {
    const f = await t.boot({ cards: 2, offersPerCard: 8, listLatency: 80, addLatency: 40 });
    await f.driver.get(DASHBOARD_URL);
    await f.until('launcher', launcher);
    await f.click('[data-ac=launcher-open]');
    await f.click('[data-ac=auto]');
    await sleep(500);
    assert.equal(f.mock.adds.length, 0, 'the switch alone adds nothing');
    await f.driver.navigate().refresh();
    await f.until('auto result', `return /^Added 16 offers/.test(q('[role=status]')?.textContent ?? '')`);
    assert.equal(f.mock.addable().length, 0);
  },
  async 'phone size with touch'(t) {
    const f = await t.boot({ cards: 6, offersPerCard: 40, sharedOffers: 10 }, { phone: true });
    await f.driver.get(DASHBOARD_URL);
    await f.until('launcher', launcher);
    const width = await f.js('return innerWidth');
    assert.ok(width > 340 && width < 420, `phone width, got ${width}`);
    assert.equal(await f.js(`return matchMedia('(pointer: coarse)').matches`), true);
    await sleep(400);
    await f.shot('phone-launcher');
    await f.click('[data-ac=launcher-open]');
    await f.until('rows', `return R.querySelectorAll('[data-ac=row]').length`);
    await sleep(500);
    await f.shot('phone-panel');
    assert.deepEqual(await f.js(`return [...R.querySelectorAll('.panel button, .panel input, .panel h2')].filter(e => !e.closest('.wallet') && e.getClientRects().length)
      .filter(e => { const b = e.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth; }).map(e => e.outerHTML.slice(0, 80))`), [], 'nothing is cut off');
    assert.equal(await f.js(`const l=q('.list'); return l.scrollWidth <= l.clientWidth`), true, 'the list fits');
    await f.click('[data-ac=add]');
    await f.until('result', `return /^Added 240 offers/.test(q('[data-ac=status]').textContent)`);
    await sleep(300);
    await f.shot('phone-finished');
    await f.click('[data-ac=view][data-view=added]');
    await sleep(200);
    await f.shot('phone-added');
    assert.equal(await f.js(`return [...R.querySelectorAll('.minis .mini')].filter(e => e.getClientRects().length).length`), 240, 'each offer shows its cards');
    assert.equal(f.mock.addable().length, 0);
  },
  async 'stops when Chase refuses; signed out adds nothing'(t) {
    const f = await t.boot({ cards: 5, offersPerCard: 60, listLatency: 80, addLimit: { after: 20, status: 429 } });
    await f.driver.get(DASHBOARD_URL);
    await f.until('launcher', launcher);
    await f.click('[data-ac=launcher-add]');
    await f.until('reason shown', `return /started refusing/.test(q('[role=status]').textContent)`);
    assert.ok(f.mock.adds.length <= 80, `sent ${f.mock.adds.length}`);
    f.mock.config.listMode = 'html';
    const before = f.mock.adds.length;
    await f.click('[data-ac=launcher-open]');
    await f.click('[data-ac=rescan]');
    await f.until('sign-in message', `return /sign in again/.test(q('.notice').textContent)`);
    assert.equal(f.mock.adds.length, before);
    return `Sent ${before} of 300 before stopping.`;
  },
};

(async () => {
  const results = await Promise.all(Object.entries(scenarios).map(async ([name, run]) => {
    let f;
    try {
      const note = await run({ boot: async (c, opts) => (f = await boot(c, opts)) });
      assert.deepEqual(f.mock.unmatched, []);
      console.log(`ok    ${name}${note ? `  (${note})` : ''}`);
      return true;
    } catch (e) {
      console.log(`FAIL  ${name}\n${e.stack}\n`);
      return false;
    } finally {
      await f?.close().catch(() => {});
    }
  }));
  process.exit(results.every(Boolean) ? 0 : 1);
})();

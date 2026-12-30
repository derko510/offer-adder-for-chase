// Tests of the UI contract. Run against ../extension (project "extension") or the stub (project "stub").
const { test, expect } = require('../lib/fixtures');

const FAILURE_WORDS = /fail|didn.?t|did not|couldn.?t|could not|wasn.?t|weren.?t|not added|error|unavailable|problem|skipped/i;
const number = (n) => new RegExp(`(?<![\\d.,])${n}(?![\\d]|[.,]\\d)`);

test.describe('scan', () => {
  test('shows merged rows and per-card counts', async ({ boot }) => {
    const { ui, mock } = await boot({
      cards: 3, offersPerCard: 14, sharedOffers: 5, duplicatesPerCard: 2, statusMix: { NEW: 2, SERVED: 1, ACTIVATED: 1 },
    });
    await ui.open();
    await ui.settled();
    const rows = await ui.rowIds();
    expect(new Set(rows).size, 'an offer must not have two rows').toBe(rows.length);
    const addable = [...new Set(mock.addable().map((k) => k.split('|')[1]))];
    expect(rows).toEqual(expect.arrayContaining(addable));
    // Offers already added everywhere may be listed or left out. Unknown ids may not appear.
    expect(rows.filter((id) => !mock.offerIds().includes(id))).toEqual([]);

    await expect(ui.ac('card')).toHaveCount(4);
    await expect(ui.card('all')).toHaveAttribute('aria-checked', 'true');
    for (const card of mock.cards) {
      const text = (await ui.card(card.id).innerText()).replaceAll(card.mask, '');
      expect(text, `count on ${card.nickname}`).toMatch(number(mock.addable(({ card: c }) => c === card).length));
    }
  });

  test('nothing is added before a click', async ({ boot }) => {
    const { ui, mock, page } = await boot({ cards: 3, offersPerCard: 10 });
    await expect(ui.ac('launcher')).toBeVisible();
    await ui.open();
    await ui.tick(mock.card(0).offers[0].id);
    await ui.card(mock.card(1).id).click();
    await ui.ac('search').fill('a');
    await ui.ac('rescan').click();
    await page.waitForTimeout(2500);
    expect(mock.adds).toEqual([]);
    expect(mock.requests.filter((r) => r.method !== 'GET')).toEqual([]);
    await expect(ui.ac('auto')).not.toBeChecked();
  });

  test('one failing card is named and does not block the others', async ({ boot }) => {
    const { ui, mock } = await boot({ cards: 4, offersPerCard: 8, failCards: [2] });
    const want = mock.addable();
    await ui.open();
    await ui.settled();
    const bad = mock.card(2);
    const messages = await ui.page.locator('offer-adder-for-chase').evaluate((host, [name, mask]) =>
      [...host.shadowRoot.querySelectorAll('*')]
        .filter((e) => e.getClientRects().length && !['STYLE', 'SCRIPT'].includes(e.tagName))
        .map((e) => `${e.innerText || ''} ${e.getAttribute('title') || ''} ${e.getAttribute('aria-label') || ''}`)
        .filter((t) => t.length < 250 && (t.includes(name) || t.includes(mask))), [bad.nickname, bad.mask]);
    expect(messages.some((t) => FAILURE_WORDS.test(t)), `a message naming ${bad.nickname} and saying it failed. Saw: ${JSON.stringify(messages)}`).toBe(true);
    await ui.ac('add').click();
    await ui.addsDone();
    expect(mock.activated()).toEqual(want);
    expect(want).toHaveLength(24);
  });

  for (const listMode of ['401', 'html']) {
    test(`signed out (${listMode}) gives a message`, async ({ boot }) => {
      const { ui, mock, page } = await boot({ cards: 2 });
      await ui.open();
      await ui.settled();
      mock.config.listMode = listMode;
      await ui.ac('rescan').click();
      await expect.poll(() => ui.messages()).toMatch(/sign(ed)?[ -]?(in|out)|log(ged)?[ -]?(in|out)|session/i);

      // Signed out from the start: no launcher, no adds, no crash.
      mock.clearLog();
      await page.reload();
      await expect.poll(() => mock.requests.filter((r) => r.kind === 'list').length).toBeGreaterThan(0);
      await ui.settled();
      await expect(ui.ac('launcher-add').filter({ visible: true })).toHaveCount(0);
      expect(mock.adds).toEqual([]);
    });
  }

  test('merchant names are shown as text, never as HTML', async ({ boot }) => {
    const evil = '<img src=x onerror=alert(1)>';
    const { ui, mock, page, dialogs } = await boot({ cards: 1, offersPerCard: 5, merchantNames: { 0: evil } });
    await ui.open();
    await expect(ui.row(mock.card(0).offers[0].id)).toContainText(evil);
    await ui.tick(mock.card(0).offers[0].id);
    await ui.ac('add').click();
    await ui.addsDone();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });
});

test.describe('adding', () => {
  test('all offers on all cards: 5 cards x 100 offers', async ({ boot }, info) => {
    const { ui, mock, shot } = await boot({ cards: 5, offersPerCard: 100, sharedOffers: 20 });
    const want = mock.addable();
    expect(want).toHaveLength(500);
    await expect(ui.ac('launcher')).toBeVisible();
    expect(mock.adds).toEqual([]);
    const t0 = Date.now();
    await ui.ac('launcher-add').click();
    await expect.poll(() => mock.adds.length, { intervals: [10] }).toBeGreaterThan(60);
    await shot('adding-in-progress');
    await expect.poll(() => mock.activated().length, { intervals: [10], timeout: 40_000 }).toBe(500);
    const clickToLast = Date.now() - t0;
    await ui.settled();
    await shot('finished-launcher');

    const s = mock.stats();
    const line = `500 adds: click to last ${clickToLast} ms, first to last ${s.firstToLastAddMs} ms, max in flight ${s.maxInFlightAdds}, add requests ${s.addRequests}`;
    console.log(`    ${line}`);
    info.annotations.push({ type: 'timing', description: line });
    expect(mock.activated()).toEqual(want);
    expect(mock.wastedAdds(), 'offers sent again although added or on their way').toEqual([]);
    expect(s.addRequests).toBe(500);
    expect(mock.addable()).toEqual([]);
  });

  test('duplicate ids in one list are sent once', async ({ boot }) => {
    const { ui, mock } = await boot({ cards: 2, offersPerCard: 10, sharedOffers: 4, duplicatesPerCard: 5, statusMix: { NEW: 1, SERVED: 1, ACTIVATED: 1 } });
    const want = mock.addable();
    await ui.ac('launcher-add').click();
    await ui.addsDone();
    expect(mock.activated()).toEqual(want);
    expect(mock.adds).toHaveLength(want.length);
  });

  test('only ticked offers, on every card that has them', async ({ boot }) => {
    const { ui, mock } = await boot({ cards: 3, offersPerCard: 10, sharedOffers: 4 });
    const ids = [mock.card(0).offers[1].id, mock.card(1).offers[6].id, mock.card(2).offers[9].id];
    const want = mock.addable(({ offer }) => ids.includes(offer.id));
    expect(want).toHaveLength(5); // one shared offer on 3 cards, two single ones
    await ui.open();
    for (const id of ids) await ui.tick(id);
    await ui.ac('add').click();
    await ui.addsDone();
    expect(mock.requested()).toEqual(want);
    expect(mock.activated()).toEqual(want);
  });

  test('select all, then untick one', async ({ boot }) => {
    const { ui, mock } = await boot({ cards: 2, offersPerCard: 8 });
    const skip = mock.card(1).offers[3].id;
    const want = mock.addable(({ offer }) => offer.id !== skip);
    await ui.open();
    await ui.ac('select-all').click();
    await ui.tick(skip);
    await ui.ac('add').click();
    await ui.addsDone();
    expect(mock.requested()).toEqual(want);
  });

  test('one-card scope only adds on that card', async ({ boot }) => {
    const { ui, mock } = await boot({ cards: 3, offersPerCard: 10, sharedOffers: 4 });
    const target = mock.card(1);
    const want = mock.addable(({ card }) => card === target);
    await ui.open();
    await ui.card(target.id).click();
    await expect(ui.card(target.id)).toHaveAttribute('aria-checked', 'true');
    await expect(ui.card('all')).toHaveAttribute('aria-checked', 'false');
    expect((await ui.rowIds()).sort()).toEqual(target.offers.map((o) => o.id).sort());
    await ui.ac('add').click();
    await ui.addsDone();
    expect(mock.requested()).toEqual(want);
    expect(mock.activated()).toEqual(want);
  });

  test('silent failures are reported, not claimed as added', async ({ boot }) => {
    const { ui, mock } = await boot({ cards: 1, offersPerCard: 23, silent: (id) => ['FIGG:5000', 'FIGG:5006', 'CDLX:7011:11-c', 'FIGG:5020'].includes(id) });
    await ui.open();
    await ui.ac('add').click();
    await ui.addsDone();
    expect(mock.activated()).toHaveLength(19);
    expect(mock.wastedAdds(), 'only offers that did not activate may be retried').toEqual([]);
    const text = await ui.status();
    expect(text, 'status says how many were added').toMatch(number(19));
    expect(text, 'status says how many were not').toMatch(number(4));
    expect(text).toMatch(FAILURE_WORDS);
    expect(text).not.toMatch(/\b23 (offers? )?added|added (all )?23\b(?! *(of|\/))/i);
  });

  for (const status of [429, 403]) {
    test(`stops promptly on ${status}`, async ({ boot }, info) => {
      const { ui, mock, page } = await boot({ cards: 5, offersPerCard: 100, addLimit: { after: 20, status } });
      await ui.open();
      await ui.ac('add').click();
      await expect.poll(() => mock.firstBlockedAt, { intervals: [20] }).not.toBeNull();
      await page.waitForTimeout(3000);
      await ui.settled();
      const late = mock.addsStartedAfter(mock.firstBlockedAt + 250);
      const line = `${status} after 20: ${mock.adds.length} of 500 sent, ${late} sent later than 250 ms after the first ${status}`;
      console.log(`    ${line}`);
      info.annotations.push({ type: 'limit', description: line });
      expect(late).toBe(0);
      expect(mock.adds.length).toBeLessThan(250);
      const text = await ui.messages();
      expect(text).toMatch(/stop|limit|block|paus|too many|later|refus|declin|again/i);
      expect(text).not.toMatch(/\b500 (offers? )?added|added (all )?500\b(?! *(of|\/))/i);
    });
  }

  test('Stop halts the run', async ({ boot }) => {
    const { ui, mock, page } = await boot({ cards: 5, offersPerCard: 100, addLatency: 800 });
    await ui.open();
    await ui.ac('add').click();
    await expect(ui.ac('stop')).toBeVisible();
    await expect.poll(() => mock.adds.length).toBeGreaterThan(0);
    await ui.ac('stop').click();
    const stoppedAt = Date.now();
    await page.waitForTimeout(3000);
    expect(mock.addsStartedAfter(stoppedAt + 250)).toBe(0);
    expect(mock.adds.length).toBeLessThan(500);
    await ui.settled();
    await expect(ui.ac('add')).toBeVisible();
  });
});

test.describe('panel', () => {
  test('search filters rows and what the main button adds', async ({ boot }) => {
    const { ui, mock } = await boot({ cards: 2, offersPerCard: 12, sharedOffers: 3, merchantNames: { 1: 'Wobbly Teapot', 7: 'Teapot Palace' } });
    const hits = mock.offerIds().filter((id) => /teapot/i.test(mock.offer(id).merchant));
    expect(hits).toHaveLength(2);
    const want = mock.addable(({ offer }) => hits.includes(offer.id));
    await ui.open();
    await ui.ac('search').fill('TEAPOT');
    await expect.poll(async () => (await ui.rowIds()).sort()).toEqual([...hits].sort());
    await ui.ac('add').click();
    await ui.addsDone();
    expect(mock.requested()).toEqual(want);
  });

  test('sorts by merchant, value, spend and end date', async ({ boot }) => {
    const { ui, mock } = await boot({ cards: 2, offersPerCard: 10, percentOnly: true });
    await ui.open();
    const keyOf = {
      merchant: (o) => o.merchant.toLowerCase(), value: (o) => o.amount, spend: (o) => o.spend, ends: (o) => Date.parse(o.end),
    };
    for (const [key, get] of Object.entries(keyOf)) {
      await ui.ac('sort', `[data-key="${key}"]`).click();
      // The first click may give either direction, so accept both.
      await expect.poll(async () => {
        const values = (await ui.rowIds()).map((id) => get(mock.offer(id)));
        const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        const same = (list) => list.every((v, i) => v === values[i]);
        return values.length === 20 && (same(sorted) || same(sorted.reverse()));
      }, { message: `rows ordered by ${key}`, timeout: 4000 }).toBe(true);
    }
  });

  test('Escape and the close button close it', async ({ boot }) => {
    const { ui, page } = await boot();
    await ui.open();
    await expect(ui.ac('panel')).toHaveAttribute('role', 'dialog');
    await page.keyboard.press('Escape');
    await expect(ui.ac('panel')).toBeHidden();
    await ui.open();
    await ui.ac('close').click();
    await expect(ui.ac('panel')).toBeHidden();
  });

  test('auto-add runs on reload only while it is on', async ({ boot }) => {
    const { ui, mock, page } = await boot({ cards: 2, offersPerCard: 10 });
    await ui.open();
    await ui.ac('auto').click();
    await expect(ui.ac('auto')).toBeChecked();
    await page.waitForTimeout(500);
    await ui.settled();

    mock.reset(); // fresh offers, whatever ticking the box did
    const want = mock.addable();
    await page.reload();
    await ui.addsDone();
    expect(mock.activated()).toEqual(want);

    // Turn it off again. Silent failures leave something addable, so the launcher is there to open.
    mock.config.silent = () => true;
    mock.reset();
    await page.reload();
    await ui.addsDone();
    if (!(await ui.ac('panel').isVisible())) await ui.open();
    await ui.ac('auto').click();
    await expect(ui.ac('auto')).not.toBeChecked();
    await page.waitForTimeout(500);
    mock.config.silent = () => false;
    mock.reset();
    await page.reload();
    await expect(ui.ac('launcher')).toBeVisible();
    await page.waitForTimeout(1500);
    expect(mock.adds).toEqual([]);
  });
});

test.describe('screenshots', () => {
  test('desktop: launcher, panel, finished, empty', async ({ boot }) => {
    const { ui, mock, shot } = await boot({ cards: 5, offersPerCard: 30, sharedOffers: 8, statusMix: { NEW: 3, SERVED: 2, ACTIVATED: 1 }, addLatency: 700 });
    await expect(ui.ac('launcher')).toBeVisible();
    await ui.page.waitForTimeout(400);
    await shot('launcher');
    await ui.open();
    await ui.page.waitForTimeout(400);
    await shot('panel');
    await ui.ac('add').click();
    await expect(ui.ac('stop')).toBeVisible();
    await expect.poll(() => mock.activated().length, { intervals: [20] }).toBeGreaterThan(0);
    await shot('panel-adding');
    await ui.addsDone();
    await shot('finished');
    await ui.ac('rescan').click();
    await ui.settled();
    expect(mock.addable()).toEqual([]);
    await shot('empty');
  });

  test('phone width: 390px', async ({ boot }) => {
    const { ui, page, shot } = await boot({ cards: 5, offersPerCard: 30, sharedOffers: 8 }, { viewport: { width: 390, height: 844 } });
    await expect(ui.ac('launcher')).toBeVisible();
    await page.waitForTimeout(400);
    await shot('launcher-390');
    await ui.open();
    await page.waitForTimeout(400);
    await shot('panel-390');
    const box = await ui.ac('panel').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});


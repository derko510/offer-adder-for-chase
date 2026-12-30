// Proves the harness: a throwaway extension loads, and every fetch it makes reaches the mock.
const path = require('path');
const { test, expect } = require('../lib/fixtures');
const { MockChase, LIST_PATH, ADD_PATH, ECI, ORIGIN } = require('../lib/mock-chase');

test.use({ extensionPath: path.join(__dirname, '../fixtures/probe-extension') });

test('content-script and service-worker fetches are all intercepted', async ({ boot }) => {
  const { page, mock } = await boot({ listLatency: 0, addLatency: 0 });
  const out = JSON.parse(await page.locator('harness-probe').textContent());
  expect(out.listNoHeader.status).toBe(200);
  expect(JSON.parse(out.listNoHeader.body).customerOffers[0].digitalAccountIdentifier).toBe(Number(mock.card(0).id));
  expect(out.listEmptyEci.status).toBe(409);
  expect(out.reco).toEqual({ status: 200, body: '' });
  expect(out.recoKeepalive).toEqual({ status: 200, body: '' });
  expect(out.background.status).toBe(200);
  for (const blocked of ['unmatched', 'unmatchedHost', 'backgroundUnmatched']) expect(out[blocked].error).toContain('Failed to fetch');
  expect(mock.unmatched).toHaveLength(3);
  mock.unmatched.length = 0; // expected here, a failure anywhere else
});

test('mock only activates when every id and token matches', async ({ boot }) => {
  const { page, mock } = await boot({ listLatency: 0, addLatency: 0, duplicatesPerCard: 1, sharedOffers: 1 });
  await page.locator('harness-probe').waitFor({ state: 'attached' });
  mock.unmatched.length = 0;
  mock.clearLog();
  const [a, b] = mock.cards;
  const send = (card, offer, change = {}) => {
    const params = new URLSearchParams({
      'recommendation-event-type-code': 'CLICK', 'recommendation-identifier': offer.recommendation,
      'enterprise-party-identifier': ECI, 'source-application-system-name': 'CHASE_WEB',
      'source-request-component-name': 'OFFERS_HUB_V2', 'offer-identifier': offer.id,
      'offer-impression-token-identifier': offer.impression, 'request-context': 'MERCHANT_OFFERS',
      'offer-session-token-identifier': card.session, 'digital-account-identifier': card.id,
      'offer-display-sequence-number': String(offer.rank), ...change,
    });
    return page.evaluate((u) => fetch(u, { credentials: 'include' }).then((r) => r.status), `https://reco.chase.com${ADD_PATH}?${params}`);
  };
  const o = a.offers[0];
  for (const change of [
    { 'offer-session-token-identifier': b.session }, { 'digital-account-identifier': b.id },
    { 'offer-impression-token-identifier': 'x' }, { 'recommendation-identifier': 'x' }, { 'enterprise-party-identifier': '' },
  ]) expect(await send(a, o, change)).toBe(200);
  expect(mock.activated()).toEqual([]);

  expect(await send(a, o)).toBe(200);
  expect(mock.activated()).toEqual([`${a.id}|${o.id}`]);
  expect(a.offers.filter((x) => x.id === o.id).map((x) => x.status)).toEqual(['ACTIVATED', 'ACTIVATED']); // both duplicates
  expect(b.offers[0].id).toBe(o.id);
  expect(b.offers[0].status).not.toBe('ACTIVATED'); // same offer on another card is untouched
  await send(a, o);
  expect(mock.wastedAdds()).toHaveLength(1);
});

test('mock failure modes and per-card lists', async ({ boot }) => {
  const { page, mock } = await boot({ listLatency: 0, addLatency: 0, cards: 3, failCards: [2], addLimit: { after: 1, status: 429 } });
  await page.locator('harness-probe').waitFor({ state: 'attached' });
  mock.unmatched.length = 0;
  mock.clearLog();
  const list = (id) => page.evaluate(async ([u, h]) => {
    const r = await fetch(u, { headers: { 'path-params': h } });
    const text = await r.text();
    return { status: r.status, text };
  }, [`${ORIGIN}${LIST_PATH}`, JSON.stringify({ enterprisePartyIdentifier: ECI, primaryDigitalAccountIdentifierList: [id] })]);
  const second = JSON.parse((await list(mock.card(1).id)).text);
  expect(second.customerOffers.map((x) => String(x.digitalAccountIdentifier))).toEqual([mock.card(1).id]);
  expect(second.digitalProfileAccounts).toHaveLength(3);
  expect((await list(mock.card(2).id)).status).toBe(500);
  mock.config.listMode = 'html';
  expect(await list(mock.card(1).id)).toMatchObject({ status: 200, text: expect.stringContaining('Sign in') });
  mock.config.listMode = '401';
  expect((await list(mock.card(1).id)).status).toBe(401);
  const add = () => page.evaluate((u) => fetch(u).then((r) => r.status), `https://reco.chase.com${ADD_PATH}?x=1`);
  expect([await add(), await add()]).toEqual([200, 429]);
});

test('generated merchants and offer ids are unique', () => {
  const mock = new MockChase({ cards: 5, offersPerCard: 100, sharedOffers: 20 });
  expect(mock.addable()).toHaveLength(500);
  expect(mock.offerIds()).toHaveLength(420);
  expect(new Set(mock.cards.flatMap((c) => c.offers.map((o) => o.merchant))).size).toBe(420);
});

test('mock overhead: 500 adds fired at once', async ({ boot }) => {
  const { page, mock } = await boot({ listLatency: 0 });
  await page.locator('harness-probe').waitFor({ state: 'attached' });
  mock.unmatched.length = 0;
  mock.clearLog();
  const ms = await page.evaluate(async (u) => {
    const t = performance.now();
    await Promise.all(Array.from({ length: 500 }, (_, i) => fetch(`${u}?n=${i}`)));
    return Math.round(performance.now() - t);
  }, `https://reco.chase.com${ADD_PATH}`);
  console.log(`    floor: 500 parallel adds take ${ms} ms here with 200 ms latency (max in flight ${mock.maxInFlightAdds})`);
  expect(mock.adds).toHaveLength(500);
});

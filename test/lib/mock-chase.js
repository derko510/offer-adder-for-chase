// Mock of the Chase offers API. All data is invented. Nothing here talks to the network.
const fs = require('fs');
const path = require('path');

const ORIGIN = 'https://secure.chase.com';
const DASHBOARD_URL = `${ORIGIN}/web/auth/dashboard#/dashboard/overview`;
const LIST_PATH = '/svc/gw/mkt/secure/gateway/ccb/marketing/offer-management/digital-customer-targeted-offers/v3/customer-offers';
const ADD_PATH = '/events/recoengine/public/recommendation/ccb/sales-relationship/crm/personalization-recommendation-interactions/v2/customer-interaction';
const ECI = 'MOCK-ECI-0001';

const DEFAULTS = {
  cards: 2,
  offersPerCard: 10,
  sharedOffers: 0, // the first N offers of every card use the same offer id on all cards
  duplicatesPerCard: 0, // the first N offers of a card appear twice in its list (same id, other impression token)
  statusMix: { NEW: 1, SERVED: 1, ACTIVATED: 0 }, // relative weights
  percentOnly: false, // true: no dollar offers, so "value" has one obvious order
  listLatency: 500,
  addLatency: 200,
  silent: () => false, // (offerId, accountId) => true: replies 200 but never activates
  merchantNames: {}, // offer index -> merchant name
  failCards: [], // card indexes whose list replies 500. Index 0 also breaks the call without a header.
  listMode: 'ok', // 'ok' | 'html' (200 sign-in page) | '401'
  addLimit: null, // { after: 20, status: 429 }: every add after the first 20 gets this status
};

const NICKNAMES = ['Freedom Flex', 'Sapphire Preferred', 'Prime Visa', 'Freedom Unlimited', 'Sapphire Reserve', 'Everyday Checking', 'Ink Business', 'Other card'];
const FIRST = ['Amber', 'Birch', 'Copper', 'Dapple', 'Ember', 'Fable', 'Gilded', 'Hollow', 'Indigo', 'Jolly', 'Kindred', 'Lively', 'Marble', 'Nimble', 'Oaken', 'Plucky', 'Quiet', 'Rustic', 'Sunny', 'Tidal', 'Umber', 'Velvet', 'Willow', 'Zesty'];
const SECOND = ['Anchor', 'Bakery', 'Cobbler', 'Diner', 'Easel', 'Florist', 'Grocer', 'Hammock', 'Inn', 'Jeweler', 'Kettle', 'Loom', 'Mercantile', 'Nursery', 'Outfitters', 'Pantry', 'Quilts', 'Roasters', 'Saddlery', 'Toys', 'Umbrellas', 'Vineyard', 'Workshop', 'Yarns', 'Bicycles', 'Candles', 'Records', 'Lighting', 'Optics', 'Stationery'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function merchantName(i) {
  const n = (i * 37 + 11) % (FIRST.length * SECOND.length); // coprime step: unique for 720 offers
  return `${FIRST[n % FIRST.length]} ${SECOND[Math.floor(n / FIRST.length)]}`;
}

class MockChase {
  constructor(config = {}) {
    this.config = { ...DEFAULTS, ...config };
    this.reset();
  }

  /** Fresh, un-added offers and an empty log. */
  reset() {
    this.build();
    this.clearLog();
  }

  clearLog() {
    this.requests = []; // every request, in arrival order
    this.adds = []; // detailed add log
    this.unmatched = []; // chase.com requests the mock does not know. They were aborted.
    this.inFlight = 0;
    this.inFlightAdds = 0;
    this.maxInFlightAdds = 0;
    this.lastActivity = Date.now();
    this.firstBlockedAt = null;
  }

  build() {
    const c = this.config;
    const bag = Object.entries(c.statusMix).flatMap(([s, n]) => Array(n).fill(s));
    this.cards = Array.from({ length: c.cards }, (_, ci) => {
      const offers = Array.from({ length: c.offersPerCard }, (_, oi) => {
        const shared = oi < c.sharedOffers;
        const i = shared ? oi : c.sharedOffers + ci * (c.offersPerCard - c.sharedOffers) + (oi - c.sharedOffers);
        return this.makeOffer(i, ci, bag[(oi + ci) % bag.length]);
      });
      const dupes = offers.slice(0, c.duplicatesPerCard).map((o) => ({ ...o, impression: `${o.impression}-again` }));
      const list = [...offers, ...dupes];
      list.forEach((o, n) => { o.rank = n + 1; });
      return {
        index: ci,
        id: String(900000001 + ci * 1111),
        nickname: NICKNAMES[ci % NICKNAMES.length],
        mask: `${ci + 1}${ci + 1}${ci + 1}${ci + 1}`,
        session: `session-token-${ci}`,
        offers: list,
      };
    });
  }

  makeOffer(i, ci, status) {
    const c = this.config;
    const dollars = !c.percentOnly && i % 5 === 4;
    const amount = 2 + ((i * 7) % 29);
    const end = new Date(Date.now() + (3 + ((i * 13) % 61)) * 864e5);
    end.setUTCHours(4, 59, 59, 0);
    return {
      id: i % 2 ? `CDLX:${7000 + i}:${i}-c` : `FIGG:${5000 + i}`,
      merchant: c.merchantNames[i] ?? merchantName(i),
      status,
      impression: `impression-${ci}-${i}`,
      recommendation: `recommendation-${ci}-${i}`,
      type: dollars ? 'DOLLAR' : 'PERCENTAGE',
      amount,
      max: amount * 3,
      spend: 10 + ((i * 11) % 31) * 5,
      end: end.toISOString().replace('.000', ''),
      days: Math.max(0, Math.floor((end - Date.now()) / 864e5)),
    };
  }

  // ---- what the tests ask ----------------------------------------------------------------

  card(index) { return this.cards[index]; }

  /** Unique "accountId|offerId" pairs still addable, optionally filtered by ({card, offer}). */
  addable(filter = () => true) {
    const keys = new Set();
    for (const card of this.cards) {
      if (this.config.failCards.includes(card.index)) continue;
      for (const offer of card.offers) if (offer.status !== 'ACTIVATED' && filter({ card, offer })) keys.add(`${card.id}|${offer.id}`);
    }
    return [...keys].sort();
  }

  /** Pairs activated by a request during this log. */
  activated() { return this.adds.filter((a) => a.result === 'activated').map((a) => a.key).sort(); }
  requested() { return [...new Set(this.adds.map((a) => a.key))].sort(); }
  /** Adds sent for something already added, or already on its way. */
  wastedAdds() { return this.adds.filter((a) => a.alreadyActivated || a.alreadyInFlight).map((a) => a.key); }
  offer(id) { return this.cards.flatMap((c) => c.offers).find((o) => o.id === id); }
  offerIds() { return [...new Set(this.cards.flatMap((c) => c.offers.map((o) => o.id)))]; }
  addsStartedAfter(t) { return this.adds.filter((a) => a.start > t).length; }

  stats() {
    const done = this.adds.filter((a) => a.end);
    const tally = {};
    for (const a of this.adds) tally[a.result ?? 'pending'] = (tally[a.result ?? 'pending'] || 0) + 1;
    return {
      addRequests: this.adds.length,
      results: tally,
      rejectReasons: [...new Set(this.adds.flatMap((a) => a.mismatches))],
      listRequests: this.requests.filter((r) => r.kind === 'list').length,
      maxInFlightAdds: this.maxInFlightAdds,
      firstToLastAddMs: done.length ? Math.max(...done.map((a) => a.end)) - this.adds[0].start : 0,
    };
  }

  // ---- routing ---------------------------------------------------------------------------

  async install(context) {
    await context.route((url) => /(^|\.)chase\.com$/i.test(url.hostname), (route) => this.handle(route));
  }

  async handle(route) {
    const request = route.request();
    const url = new URL(request.url());
    const isGet = request.method() === 'GET';
    let kind = 'unmatched';
    if (isGet && url.hostname === 'secure.chase.com' && url.pathname === '/web/auth/dashboard') kind = 'page';
    else if (isGet && url.hostname === 'secure.chase.com' && url.pathname === LIST_PATH) kind = 'list';
    else if (isGet && url.hostname === 'reco.chase.com' && url.pathname === ADD_PATH) kind = 'add';
    else if (isGet && url.hostname === 'asset.chase.com' && /^\/content\/services\/(structured-image\/card-art\.json|rendition)\//.test(url.pathname)) kind = 'art';
    else if (url.pathname === '/favicon.ico') kind = 'favicon';

    const entry = { kind, method: request.method(), url: request.url(), at: Date.now() };
    this.requests.push(entry);
    if (kind === 'unmatched' || kind === 'favicon') {
      if (kind === 'unmatched') this.unmatched.push(`${entry.method} ${entry.url}`);
      return route.abort('blockedbyclient').catch(() => {});
    }
    const log = this.requests; // a reset() mid-request must not touch the new log's counters
    this.inFlight++;
    this.lastActivity = Date.now();
    try {
      let reply;
      if (kind === 'page') reply = this.page();
      else if (kind === 'list') reply = await this.list(request, entry);
      else if (kind === 'art') reply = this.art(url);
      else reply = await this.add(url, entry);
      entry.status = reply.status ?? 200;
      // The page may navigate or abort while we wait. That is not a harness failure.
      await route.fulfill(reply).catch(() => {});
    } finally {
      if (log === this.requests) {
        this.inFlight--;
        this.lastActivity = Date.now();
      }
    }
  }

  /** Card pictures: a lookup by design code, then the image. ART_DIR can point at real PNGs (1.png, 2.png, ...) for a visual check. */
  art(url) {
    const headers = { 'access-control-allow-origin': '*' };
    const code = url.pathname.match(/MOCK0(\d)/)?.[1] ?? 6; // 6: Chase's plain card
    if (url.pathname.includes('card-art.json')) {
      const image = `/content/services/rendition/image.large.png/mock/MOCK0${code}.png`;
      return { status: 200, headers, contentType: 'application/json', body: JSON.stringify({ success: true, result: { images: [{ renditions: { small: image, medium: image, large: image } }] } }) };
    }
    if (process.env.ART_DIR) return { status: 200, headers, contentType: 'image/png', body: fs.readFileSync(path.join(process.env.ART_DIR, `${Number(code) + 1}-large.png`)) };
    const hue = Number(code) * 47 + 200;
    return { status: 200, headers, contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 270 170"><rect width="270" height="170" rx="12" fill="hsl(${hue} 60% 30%)"/><circle cx="215" cy="130" r="22" fill="hsl(${hue} 60% 60%)"/></svg>` };
  }

  page() {
    const rows = this.cards.map((c) => `<li><span>${c.nickname} (...${c.mask})</span><span>$0.00</span></li>`).join('');
    const html = fs.readFileSync(path.join(__dirname, 'dashboard.html'), 'utf8').replace('<!--CARDS-->', rows);
    return { status: 200, contentType: 'text/html; charset=utf-8', body: html };
  }

  async list(request, entry) {
    const c = this.config;
    await wait(c.listLatency);
    const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (c.listMode === '401') return json(401, { error: 'unauthorized' });
    if (c.listMode === 'html') return { status: 200, contentType: 'text/html', body: '<!doctype html><title>Sign in</title><form>Sign in</form>' };

    const header = (await request.allHeaders())['path-params'];
    let wanted = [this.cards[0]];
    if (header !== undefined) {
      let params;
      try { params = JSON.parse(header); } catch { return json(400, { error: 'bad path-params' }); }
      if (params.enterprisePartyIdentifier !== undefined && params.enterprisePartyIdentifier !== ECI) return json(409, { error: 'conflict' });
      const ids = (params.primaryDigitalAccountIdentifierList || []).map(String);
      entry.accounts = ids;
      if (ids.length) wanted = this.cards.filter((card) => ids.includes(card.id));
    }
    if (wanted.some((card) => c.failCards.includes(card.index))) return json(500, { error: 'mock failure' });
    return json(200, {
      carouselsEnabledIndicator: true,
      categories: [],
      vendorCategories: [],
      primaryIndividualEnterprisePartyIdentifier: ECI,
      digitalProfileAccounts: this.cards.map((card) => ({
        accountNickname: card.nickname,
        accountProductClassificationName: 'PERSONAL',
        accountGroupName: card.index === 5 ? 'DEPOSIT' : 'CARD',
        cardDesignIdentifier: card.index === 5 || card.index === this.config.noDesign ? null : `MOCK0${card.index}`, // the sixth account has no picture, like checking
        digitalAccountIdentifier: Number(card.id),
        maskedAccountNumber: card.mask,
        shoppingEligibilityIndicator: true,
      })),
      customerOffers: wanted.map((card) => ({
        digitalAccountIdentifier: Number(card.id),
        customerOfferSessionTokenIdentifier: card.session,
        totalAvailableOfferCount: card.offers.filter((o) => o.status !== 'ACTIVATED').length,
        totalActivatedOfferCount: card.offers.filter((o) => o.status === 'ACTIVATED').length,
        offers: card.offers.map((o) => this.offerJson(o)),
      })),
    });
  }

  offerJson(o) {
    return {
      offerIdentifier: o.id,
      rankNumber: o.rank,
      offerStatusName: o.status,
      offerImpressionTokenIdentifier: o.impression,
      recommendationIdentifier: o.recommendation,
      merchantDetails: { merchantName: o.merchant },
      offerDetails: {
        offerStartTimestamp: '2026-11-01T05:00:00Z',
        offerEndTimestamp: o.end,
        remainingDaysCount: o.days,
        offerOptions: [{ offerRewardTypeCode: o.type, offerAmount: o.amount, maximumRewardOfferAmount: o.max, minimumSpendingAmount: o.spend }],
      },
      offerDisplayDetails: {
        offerHeaderText: o.type === 'DOLLAR' ? `$${o.amount} cash back` : `${o.amount}% cash back`,
        rewardDescriptionText: `Spend $${o.spend} or more. Up to $${o.max} back.`,
        images: {},
      },
    };
  }

  async add(url, entry) {
    const q = (name) => url.searchParams.get(name);
    const key = `${q('digital-account-identifier')}|${q('offer-identifier')}`;
    const card = this.cards.find((c) => c.id === q('digital-account-identifier'));
    const sameId = card ? card.offers.filter((o) => o.id === q('offer-identifier')) : [];
    const hit = sameId.find((o) => o.impression === q('offer-impression-token-identifier'));

    const mismatches = [];
    const check = (name, expected) => { if (q(name) !== expected) mismatches.push(name); };
    check('recommendation-event-type-code', 'CLICK');
    check('source-application-system-name', 'CHASE_WEB');
    check('source-request-component-name', 'OFFERS_HUB_V2');
    check('request-context', 'MERCHANT_OFFERS');
    check('enterprise-party-identifier', ECI);
    if (!card) mismatches.push('digital-account-identifier');
    else check('offer-session-token-identifier', card.session);
    if (card && !sameId.length) mismatches.push('offer-identifier');
    else if (card && !hit) mismatches.push('offer-impression-token-identifier');
    if (hit) check('recommendation-identifier', hit.recommendation);
    if (!/^\d+$/.test(q('offer-display-sequence-number') || '')) mismatches.push('offer-display-sequence-number');

    const add = {
      key, mismatches, start: entry.at, end: null, result: null,
      alreadyActivated: sameId.some((o) => o.status === 'ACTIVATED'),
      alreadyInFlight: this.adds.some((a) => a.key === key && !a.end),
    };
    this.adds.push(add);
    const limit = this.config.addLimit;
    const blocked = limit && this.adds.length > limit.after;
    const log = this.adds;
    this.inFlightAdds++;
    this.maxInFlightAdds = Math.max(this.maxInFlightAdds, this.inFlightAdds);

    await wait(this.config.addLatency);

    if (log === this.adds) this.inFlightAdds--;
    add.end = Date.now();
    const cors = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true' };
    if (blocked) {
      add.result = 'blocked';
      if (log === this.adds) this.firstBlockedAt ??= add.end;
      return { status: limit.status, headers: cors, body: '' };
    }
    if (mismatches.length) add.result = 'mismatch';
    else if (this.config.silent(hit.id, card.id)) add.result = 'silent';
    else {
      add.result = add.alreadyActivated ? 'already' : 'activated';
      for (const o of sameId) o.status = 'ACTIVATED';
    }
    return { status: 200, headers: cors, body: '' };
  }
}

module.exports = { MockChase, DASHBOARD_URL, LIST_PATH, ADD_PATH, ORIGIN, ECI };

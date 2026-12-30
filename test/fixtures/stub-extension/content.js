// Test fixture. The least code that satisfies the UI contract, so contract.spec.js can be proven to
// pass. Each bug('...') is a deliberate fault that scripts/prove.js uses to prove the specs can fail.
(async () => {
  const LIST = '/svc/gw/mkt/secure/gateway/ccb/marketing/offer-management/digital-customer-targeted-offers/v3/customer-offers';
  const ADD = 'https://reco.chase.com/events/recoengine/public/recommendation/ccb/sales-relationship/crm/personalization-recommendation-interactions/v2/customer-interaction';
  const bug = (name) => globalThis.STUB_BUG === name;
  const S = { cards: [], pairs: [], failed: [], eci: '', scope: 'all', q: '', sort: 'merchant', ticked: new Set(), open: false, busy: false, stop: false, status: '', auto: false };

  const host = document.createElement('offer-adder-for-chase');
  const root = host.attachShadow({ mode: 'open' });
  document.documentElement.append(host);
  root.innerHTML = `<style>
    [hidden]{display:none!important} *{box-sizing:border-box} :host{font:14px sans-serif}
    [data-ac=launcher],[data-ac=panel]{position:fixed;right:0;bottom:0;background:#fff;border:1px solid #888;padding:10px;z-index:9;max-width:100vw}
    [data-ac=panel]{top:0;width:min(560px,100vw);overflow:auto} [data-ac=row]{display:flex;gap:8px;padding:4px 0}
  </style>
  <div data-ac="launcher" hidden><button data-ac="launcher-add">Add all</button> <button data-ac="launcher-open">Open</button></div>
  <div data-ac="panel" role="dialog" hidden><button data-ac="close">Close</button><button data-ac="rescan">Rescan</button>
    <label><input type="checkbox" data-ac="auto">Auto</label><p id="failed"></p><div id="cards" role="radiogroup"></div><input data-ac="search">
    <div>${['merchant', 'value', 'spend', 'ends'].map((k) => `<button data-ac="sort" data-key="${k}">${k}</button>`).join('')}</div>
    <input type="checkbox" data-ac="select-all"><div id="rows"></div>
    <button data-ac="add">Add</button><button data-ac="stop" hidden>Stop</button><p data-ac="status" role="status"></p></div>`;
  const $ = (name) => root.querySelector(`[data-ac="${name}"]`);

  async function list(accountId) {
    const headers = accountId ? { 'path-params': JSON.stringify({ enterprisePartyIdentifier: S.eci, primaryDigitalAccountIdentifierList: [accountId] }) } : {};
    const r = await fetch(LIST, { credentials: 'include', headers });
    if (r.status === 401 || (r.ok && !(r.headers.get('content-type') || '').includes('json'))) throw new Error('signed-out');
    if (!r.ok) throw new Error(`http ${r.status}`);
    return r.json();
  }

  async function load() {
    S.pairs = []; S.failed = [];
    try {
      const first = await list();
      S.eci = first.primaryIndividualEnterprisePartyIdentifier;
      S.cards = first.digitalProfileAccounts.map((a) => ({ id: String(a.digitalAccountIdentifier), name: a.accountNickname, mask: a.maskedAccountNumber }));
      const take = (json) => json.customerOffers.forEach((co) => {
        const seen = new Set();
        co.offers.forEach((o) => {
          if (seen.has(o.offerIdentifier) && !bug('duplicates')) return;
          seen.add(o.offerIdentifier);
          S.pairs.push({ card: String(co.digitalAccountIdentifier), session: co.customerOfferSessionTokenIdentifier, o, id: o.offerIdentifier, done: o.offerStatusName === 'ACTIVATED' });
        });
      });
      take(first);
      await Promise.all(S.cards.slice(1).map((c) => list(c.id).then(take, () => S.failed.push(c))));
      return true;
    } catch (e) {
      S.cards = [];
      if (!bug('signedOutQuiet')) S.status = e.message === 'signed-out' ? 'You are signed out. Sign in and scan again.' : 'Could not load offers.';
      return false;
    }
  }

  const inScope = (p) => S.scope === 'all' || bug('ignoreScope') || p.card === S.scope;
  const visible = (p) => inScope(p) && p.o.merchantDetails.merchantName.toLowerCase().includes(S.q.toLowerCase());
  const opt = (o) => o.offerDetails.offerOptions[0];
  const KEYS = { merchant: (o) => o.merchantDetails.merchantName.toLowerCase(), value: (o) => opt(o).offerAmount, spend: (o) => opt(o).minimumSpendingAmount, ends: (o) => o.offerDetails.offerEndTimestamp };

  function render() {
    $('launcher').hidden = S.open || !S.pairs.some((p) => !p.done);
    $('panel').hidden = !S.open;
    $('stop').hidden = !S.busy; $('add').hidden = S.busy;
    $('status').textContent = S.status; $('auto').checked = S.auto;
    root.getElementById('failed').textContent = bug('failedCardQuiet') ? '' : S.failed.map((c) => `${c.name} could not be loaded`).join(', ');
    root.getElementById('cards').replaceChildren(...[{ id: 'all', name: 'All' }, ...S.cards].map((c) => {
      const b = document.createElement('button');
      b.dataset.ac = 'card'; b.dataset.card = c.id;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(S.scope === c.id));
      b.textContent = `${c.name} ${S.pairs.filter((p) => !p.done && (c.id === 'all' || p.card === c.id)).length}`;
      b.onclick = () => { S.scope = c.id; render(); };
      return b;
    }));
    const byId = new Map();
    S.pairs.filter(visible).forEach((p) => byId.set(p.id, p));
    const key = KEYS[bug('badSort') ? 'merchant' : S.sort];
    root.getElementById('rows').replaceChildren(...[...byId.values()].sort((a, b) => (key(a.o) < key(b.o) ? -1 : 1)).map((p) => {
      const row = document.createElement('div');
      row.dataset.ac = 'row'; row.dataset.offer = p.id;
      const box = document.createElement('input');
      box.type = 'checkbox'; box.dataset.ac = 'row-check'; box.checked = S.ticked.has(p.id);
      box.onchange = () => { if (box.checked) S.ticked.add(p.id); else S.ticked.delete(p.id); };
      const name = document.createElement('span');
      if (bug('html')) name.innerHTML = p.o.merchantDetails.merchantName; else name.textContent = p.o.merchantDetails.merchantName;
      row.append(box, name);
      return row;
    }));
  }

  async function sendAll(jobs) {
    let next = 0;
    const worker = async () => {
      while (next < jobs.length && !S.stop) {
        const p = jobs[next++];
        const q = new URLSearchParams({
          'recommendation-event-type-code': 'CLICK', 'recommendation-identifier': p.o.recommendationIdentifier, 'enterprise-party-identifier': S.eci,
          'source-application-system-name': 'CHASE_WEB', 'source-request-component-name': 'OFFERS_HUB_V2', 'offer-identifier': p.id,
          'offer-impression-token-identifier': p.o.offerImpressionTokenIdentifier, 'request-context': 'MERCHANT_OFFERS',
          'offer-session-token-identifier': p.session, 'digital-account-identifier': p.card, 'offer-display-sequence-number': p.o.rankNumber,
        });
        const r = await fetch(`${ADD}?${q}`, { credentials: 'include' }).catch(() => ({ status: 0 }));
        if (bug('double')) await fetch(`${ADD}?${q}`, { credentials: 'include' });
        if ((r.status === 429 || r.status === 403) && !bug('ignoreLimit')) { S.stop = true; S.limited = true; }
      }
    };
    await Promise.all(Array.from({ length: 50 }, worker));
  }

  async function add(jobs) {
    if (S.busy || !jobs.length) return;
    Object.assign(S, { busy: true, stop: false, limited: false, status: `Adding ${jobs.length}` });
    render();
    await sendAll(jobs);
    const ids = new Set(jobs.map((p) => `${p.card}|${p.id}`));
    await load();
    const left = S.pairs.filter((p) => ids.has(`${p.card}|${p.id}`) && !p.done).length;
    S.status = bug('claimAll') ? `Added ${jobs.length}` : `Added ${jobs.length - left}.${left ? ` ${left} not added.` : ''}${S.limited ? ' Chase asked us to stop. Try later.' : ''}`;
    S.busy = false; S.ticked.clear();
    render();
  }

  $('launcher-add').onclick = () => add(S.pairs.filter((p) => !p.done));
  $('launcher-open').onclick = () => { S.open = true; render(); };
  $('close').onclick = () => { S.open = false; render(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.open && !bug('noEscape')) { S.open = false; render(); } });
  $('search').oninput = (e) => { S.q = e.target.value; render(); };
  root.querySelectorAll('[data-ac=sort]').forEach((b) => { b.onclick = () => { S.sort = b.dataset.key; render(); }; });
  $('select-all').onclick = (e) => { S.pairs.filter(visible).forEach((p) => (e.target.checked ? S.ticked.add(p.id) : S.ticked.delete(p.id))); render(); };
  $('add').onclick = () => add(S.pairs.filter((p) => !p.done && visible(p) && (!S.ticked.size || bug('ignoreTicks') || S.ticked.has(p.id))));
  $('stop').onclick = () => { if (!bug('ignoreStop')) S.stop = true; };
  $('auto').onchange = (e) => { S.auto = e.target.checked; if (!bug('forgetAuto')) chrome.storage.local.set({ auto: S.auto }); };
  $('rescan').onclick = async () => { S.status = 'Scanning'; render(); if (await load()) S.status = ''; render(); };

  S.auto = (await chrome.storage.local.get('auto')).auto === true;
  await load();
  render();
  if (S.auto || bug('eager')) add(S.pairs.filter((p) => !p.done));
})();

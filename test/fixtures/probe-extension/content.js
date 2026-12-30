// Proves that a content script loads on the mocked dashboard and what its fetches hit.
(async () => {
  const LIST = 'https://secure.chase.com/svc/gw/mkt/secure/gateway/ccb/marketing/offer-management/digital-customer-targeted-offers/v3/customer-offers?probe=1';
  const RECO = 'https://reco.chase.com/events/recoengine/public/recommendation/ccb/sales-relationship/crm/personalization-recommendation-interactions/v2/customer-interaction?probe=1';
  const get = (url, init) => fetch(url, init).then(async (r) => ({ status: r.status, body: await r.text() }), (e) => ({ error: String(e) }));
  const out = {};
  out.listNoHeader = await get(LIST, { credentials: 'include' });
  out.listEmptyEci = await get(LIST, { headers: { 'path-params': JSON.stringify({ enterprisePartyIdentifier: '', primaryDigitalAccountIdentifierList: ['1'] }) } });
  out.reco = await get(RECO, { credentials: 'include' });
  out.recoKeepalive = await get(RECO, { credentials: 'include', keepalive: true });
  out.unmatched = await get('https://secure.chase.com/not/mocked');
  out.unmatchedHost = await get('https://other.chase.com/x');
  out.background = await chrome.runtime.sendMessage({ url: LIST });
  out.backgroundUnmatched = await chrome.runtime.sendMessage({ url: 'https://secure.chase.com/not/mocked-bg' });
  const el = document.createElement('harness-probe');
  el.textContent = JSON.stringify(out);
  document.documentElement.append(el);
})();

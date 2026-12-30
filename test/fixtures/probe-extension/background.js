// Fetches a URL from the service worker so the harness can prove whether those are routed too.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  fetch(msg.url).then(async (r) => reply({ status: r.status, body: await r.text() }), (e) => reply({ error: String(e) }));
  return true;
});

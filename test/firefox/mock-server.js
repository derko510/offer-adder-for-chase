// Serves MockChase over real TLS through a local proxy, because Playwright can't load extensions in Firefox.
// The proxy knows only chase.com and answers it locally. Every other host is refused, so nothing leaves this PC.
const http = require('http');
const http2 = require('http2');
const net = require('net');
const selfsigned = require('selfsigned');

async function serve(mock) {
  const pems = await selfsigned.generate([{ name: 'commonName', value: 'secure.chase.com' }], {
    keySize: 2048,
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: '*.chase.com' }] }],
  });
  const headersSeen = [];
  const tls = http2.createSecureServer({ key: pems.private, cert: pems.cert, allowHTTP1: true, settings: { maxConcurrentStreams: 200 } }, (req, res) => {
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith(':')));
    const url = `https://${req.headers[':authority'] ?? req.headers.host}${req.url}`;
    headersSeen.push({ url, method: req.method, headers });
    mock.handle({
      request: () => ({ url: () => url, method: () => req.method, allHeaders: async () => headers }),
      fulfill: async ({ status = 200, contentType, headers: extra = {}, body = '' }) => {
        if (res.destroyed || res.stream?.destroyed) return;
        res.writeHead(status, { ...(contentType ? { 'content-type': contentType } : {}), ...extra });
        res.end(body);
      },
      abort: async () => { if (!res.stream?.destroyed) { res.writeHead(404); res.end(); } },
    });
  });
  tls.on('sessionError', () => {});
  await new Promise((r) => tls.listen(0, '127.0.0.1', r));

  const sockets = new Set();
  const proxy = http.createServer((req, res) => { res.writeHead(403); res.end(); });
  proxy.on('connect', (req, client) => {
    client.on('error', () => {});
    if (!/^([\w-]+\.)*chase\.com:443$/.test(req.url)) return client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const up = net.connect(tls.address().port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n');
      up.pipe(client).pipe(up);
    });
    up.on('error', () => client.destroy());
    client.on('close', () => up.destroy());
    sockets.add(client).add(up);
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  return {
    port: proxy.address().port,
    headersSeen,
    close() { for (const s of sockets) s.destroy(); proxy.close(); tls.close(); },
  };
}

module.exports = { serve };

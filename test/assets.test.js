import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { assetHead, fontHead, pickEncoding, serveAsset, speculationRulesHeader } from '../src/assets.js';
import { sendBody } from '../src/compress.js';

/** A response double that records what a handler wrote. */
function fakeResponse() {
  const headers = {};
  return {
    statusCode: 200, headers, body: null, writableEnded: false, destroyed: false, streaming: false,
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    getHeader(name) { return headers[name.toLowerCase()]; },
    writeHead(status, h) { this.statusCode = status; for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v; },
    end(body) { this.body = body; this.writableEnded = true; this.onEnd?.(); },
  };
}
const request = (encoding = '', method = 'GET') => ({ method, headers: { 'accept-encoding': encoding } });
const hrefIn = (html, re) => html.match(re)?.[1];

test('the encoding offered is honoured, and a q=0 is a refusal', () => {
  assert.equal(pickEncoding('gzip, deflate, br, zstd'), 'br');
  assert.equal(pickEncoding('gzip'), 'gzip');
  assert.equal(pickEncoding('br;q=0, gzip;q=0.5'), 'gzip');
  assert.equal(pickEncoding(''), null);
  assert.equal(pickEncoding(undefined), null);
});

test('the stylesheet is served under its hash, compressed, and cached for a year', () => {
  const href = hrefIn(assetHead(), /href="(\/assets\/app\.[0-9a-f]{12}\.css)"/);
  assert.ok(href, 'the head links a hashed stylesheet');
  const res = fakeResponse();
  assert.equal(serveAsset(request('br'), res, href), true);
  assert.equal(res.headers['content-encoding'], 'br');
  assert.match(res.headers['cache-control'], /immutable/);
  const css = zlib.brotliDecompressSync(res.body).toString('utf8');
  assert.match(css, /@font-face\{font-family:"Inter"/);
  assert.ok(css.includes('#526547'));
  // A client that takes nothing compressed still gets the file.
  const plain = fakeResponse();
  serveAsset(request(''), plain, href);
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.body.toString('utf8'), css);
});

test('every face the stylesheet names is a file the server has', () => {
  const css = zlib.gunzipSync((() => { const r = fakeResponse(); serveAsset(request('gzip'), r, hrefIn(fontHead(), /href="(\/assets\/fonts\.[0-9a-f]{12}\.css)"/)); return r.body; })()).toString();
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  assert.equal(urls.length, 4);
  for (const url of urls) {
    const res = fakeResponse();
    assert.equal(serveAsset(request('br'), res, url), true, `${url} is not served`);
    assert.equal(res.headers['content-type'], 'font/woff2');
    assert.equal(res.headers['content-encoding'], undefined, 'woff2 is already compressed');
  }
  assert.match(fontHead(), /rel="preload"[^>]+as="font"[^>]+crossorigin/);
});

test('an unknown path under /assets is left to the caller', () => {
  assert.equal(serveAsset(request('br'), fakeResponse(), '/assets/app.000000000000.css'), false);
});

test('prefetching never reaches a link that does something', () => {
  const href = JSON.parse(speculationRulesHeader());
  const res = fakeResponse();
  serveAsset(request(''), res, href);
  assert.equal(res.headers['content-type'], 'application/speculationrules+json');
  const rules = JSON.parse(res.body.toString('utf8'));
  const text = JSON.stringify(rules);
  for (const risky of ['logout', 'retry=', 'key=', 'view=printer']) assert.ok(text.includes(risky), `${risky} is not excluded`);
  assert.equal(rules.prefetch[0].eagerness, 'moderate');
});

test('a page goes out compressed when the browser can take it, and whole when not', async () => {
  const html = `<!doctype html>${'<tr><td>pesanan</td></tr>'.repeat(500)}</html>`;
  const res = fakeResponse();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const ended = new Promise((resolve) => { res.onEnd = resolve; });
  sendBody(request('gzip, br'), res, html);
  assert.equal(res.streaming, true, 'server.js must not end it while it compresses');
  await ended;
  assert.equal(res.headers['content-encoding'], 'br');
  assert.equal(res.headers.vary, 'Accept-Encoding');
  assert.ok(res.body.length < html.length / 5);
  assert.equal(zlib.brotliDecompressSync(res.body).toString('utf8'), html);

  const small = fakeResponse();
  small.setHeader('Content-Type', 'text/html; charset=utf-8');
  sendBody(request('br'), small, '<p>ok</p>');
  assert.equal(small.body, '<p>ok</p>');
  assert.equal(small.headers['content-encoding'], undefined);

  const pdf = fakeResponse();
  pdf.setHeader('Content-Type', 'application/pdf');
  sendBody(request('br'), pdf, Buffer.alloc(4096));
  assert.equal(pdf.headers['content-encoding'], undefined, 'binary goes out as it is');
});

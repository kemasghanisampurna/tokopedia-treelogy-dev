import zlib from 'node:zlib';
import { pickEncoding } from './assets.js';

/**
 * Ends a response with its body compressed when the browser can take it.
 *
 * nginx in front of this process does not compress what it proxies, so a dashboard page
 * - often a few hundred kilobytes of HTML with every order on it - crossed the network
 * as plain text. Brotli at quality 4 shrinks markup like this by roughly five to ten
 * times and costs a millisecond or two, and it runs on libuv's thread pool, not on the
 * event loop that is also serving everybody else.
 *
 * Small bodies, binary bodies and anything already encoded go out untouched.
 *
 * The response is marked `streaming` while compression runs: server.js ends any response
 * a handler has returned from, and would otherwise end this one empty.
 */
const MIN_BYTES = 1024;
const COMPRESSIBLE = /^(text\/|application\/(json|javascript)|image\/svg\+xml)/i;

export function sendBody(req, res, body) {
  const size = body == null ? 0 : Buffer.byteLength(body);
  const type = String(res.getHeader('Content-Type') ?? '');
  const encoding = size >= MIN_BYTES && COMPRESSIBLE.test(type) && !res.getHeader('Content-Encoding')
    ? pickEncoding(req.headers['accept-encoding'])
    : null;
  if (!encoding) {
    res.end(body);
    return;
  }

  res.streaming = true;
  const finish = (error, out) => {
    if (res.writableEnded || res.destroyed) return;
    if (error) {
      console.warn(`compress: ${encoding} gagal, dikirim apa adanya - ${error.message}`);
      res.end(body);
      return;
    }
    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Length', out.length);
    res.end(req.method === 'HEAD' ? undefined : out);
  };
  if (encoding === 'br') {
    zlib.brotliCompress(body, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: size },
    }, finish);
  } else {
    zlib.gzip(body, { level: 6 }, finish);
  }
}

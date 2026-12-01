import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldServeMaintenance, maintenanceActive, sendMaintenance, CLOSED_PATHS, MAINTENANCE_HTML,
} from '../src/maintenance.js';

const viaNginx = { headers: { 'x-real-ip': '203.0.113.9' }, method: 'GET' };
const direct = { headers: {}, method: 'GET' };
const on = { MAINTENANCE: '1' };

test('pages people open are closed when the request came through nginx', () => {
  for (const path of ['/', '/api/dashboard', '/api/labels', '/api/export', '/api/events', '/api/activate']) {
    assert.equal(shouldServeMaintenance(viaNginx, path, on), true, path);
  }
});

test('machine doors stay open: webhooks, deploy, health, catalogue, print agent, sync', () => {
  for (const path of [
    '/api/deploy', '/api/status', '/api/catalog', '/api/print-agent', '/api/mekari-sync',
    '/api/webhook/shopify', '/api/webhook/shopee', '/api/webhook/tiktok',
    '/api/callback', '/api/shopee/callback', '/api/internal/order-edit',
  ]) {
    assert.equal(CLOSED_PATHS.has(path), false, path);
    assert.equal(shouldServeMaintenance(viaNginx, path, on), false, path);
  }
});

test('the deploy smoke test, calling 127.0.0.1:3000 directly, still reaches the pages', () => {
  assert.equal(shouldServeMaintenance(direct, '/api/dashboard', on), false);
});

test('MAINTENANCE=0 reopens everything without a code change', () => {
  assert.equal(maintenanceActive({ MAINTENANCE: '0' }), false);
  assert.equal(shouldServeMaintenance(viaNginx, '/api/dashboard', { MAINTENANCE: '0' }), false);
});

test('an open tab reconnecting its stream is told once, and not again for a day', () => {
  let status; let headers; let body = '';
  const res = { writeHead: (s, h) => { status = s; headers = h; }, write: (c) => { body += c; }, end: () => {} };
  sendMaintenance({ method: 'GET' }, res, '/api/events');
  assert.equal(status, 200);
  assert.match(headers['Content-Type'], /text\/event-stream/);
  assert.match(body, /^retry: 86400000\n/);
  assert.match(body, /event: maintenance\n/);
  assert.match(body, /event: alert\ndata: .*pemeliharaan/);
  assert.doesNotMatch(body, /^id:/m, 'no id, so it is not remembered as a real alert');
});

test('the closed page answers 503 with the maintenance notice and is never cached', () => {
  let status; let headers; let body;
  const res = { writeHead: (s, h) => { status = s; headers = h; }, end: (b) => { body = b; } };
  sendMaintenance({ method: 'GET' }, res);
  assert.equal(status, 503);
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.match(body, /Sedang dalam pemeliharaan/);
  assert.match(MAINTENANCE_HTML, /Under maintenance/);
});

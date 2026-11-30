import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase } from '../src/database.js';
import { createHandler } from '../src/app.js';
import { hashPassword } from '../src/security.js';

function client(base) {
  let cookie = ''; let csrf = '';
  return {
    async request(path, options = {}) {
      const headers = new Headers(options.headers || {});
      if (cookie) headers.set('cookie', cookie);
      if (options.mutating) headers.set('x-csrf-token', csrf);
      const response = await fetch(`${base}${path}`, { ...options, headers });
      const setCookies = response.headers.getSetCookie?.() || [];
      if (setCookies.length) {
        cookie = setCookies.map((item) => item.split(';')[0]).join('; ');
        const csrfCookie = setCookies.map((item) => item.split(';')[0]).find((item) => item.startsWith('csrf='));
        if (csrfCookie) csrf = decodeURIComponent(csrfCookie.slice(5));
      }
      const data = await response.json();
      return { response, data };
    },
  };
}

test('RBAC, product management, checkout transaction and inventory update', async (t) => {
  const db = createDatabase(':memory:');
  const adminInsert = db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,'admin')")
    .run('Admin', 'admin@example.com', hashPassword('Admin-Strong-Password-2026'));
  const adminId = Number(adminInsert.lastInsertRowid);
  const server = http.createServer(createHandler({ db, env: { NODE_ENV: 'test' } }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = client(base); const customer = client(base); const outsider = client(base);
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); db.close(); });

  const adminLogin = await admin.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.com', password: 'Admin-Strong-Password-2026' }) });
  assert.equal(adminLogin.response.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');

  const product = await admin.request('/api/admin/products', { method: 'POST', mutating: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku: 'DEMO-001', name: 'Demo Product', description: 'Test item for the checkout flow.', category: 'Demo', priceCents: 2599, stock: 5 }) });
  assert.equal(product.response.status, 201);
  const productId = product.data.product.id;

  const register = await customer.request('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Customer', email: 'customer@example.com', password: 'Customer-Strong-Password-2026' }) });
  assert.equal(register.response.status, 201);

  const forbidden = await customer.request('/api/admin/products', { method: 'POST', mutating: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku: 'NO-ACCESS', name: 'No access', priceCents: 100, stock: 1 }) });
  assert.equal(forbidden.response.status, 403);

  const added = await customer.request('/api/cart/items', { method: 'POST', mutating: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ productId, quantity: 2 }) });
  assert.equal(added.response.status, 200);
  const checkout = await customer.request('/api/orders/checkout', { method: 'POST', mutating: true, headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(checkout.response.status, 201);
  assert.equal(checkout.data.order.totalCents, 5198);
  assert.equal(checkout.data.payment.mode, 'demo');

  const stock = db.prepare('SELECT stock FROM products WHERE id = ?').get(productId);
  assert.equal(stock.stock, 3);
  const processing = await admin.request(`/api/admin/orders/${checkout.data.order.id}/status`, { method: 'PATCH', mutating: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'processing' }) });
  assert.equal(processing.response.status, 200);
  const cancelled = await admin.request(`/api/admin/orders/${checkout.data.order.id}/status`, { method: 'PATCH', mutating: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'cancelled' }) });
  assert.equal(cancelled.response.status, 200);
  const restoredStock = db.prepare('SELECT stock FROM products WHERE id = ?').get(productId);
  assert.equal(restoredStock.stock, 5);
  const logs = await admin.request('/api/admin/audit-logs');
  assert.equal(logs.response.status, 200);
  assert.ok(logs.data.logs.some((entry) => entry.action === 'product.created'));
  assert.equal(db.prepare('SELECT id FROM users WHERE id = ?').get(adminId).id, adminId);

  const staticAdmin = await fetch(`${base}/admin`);
  assert.equal(staticAdmin.status, 200);
  assert.match(await staticAdmin.text(), /Admin workspace/);
});

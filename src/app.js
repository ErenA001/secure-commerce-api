import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSession, getSession, hashPassword, verifyPassword, csrfIsValid, sessionCookies, clearSessionCookies } from './security.js';
import { readJson, sendJson, setSecurityHeaders, safeText } from './http.js';

const RATE = new Map();
const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const STATIC_FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/admin': ['admin.html', 'text/html; charset=utf-8'], '/admin.html': ['admin.html', 'text/html; charset=utf-8'], '/admin.js': ['admin.js', 'text/javascript; charset=utf-8'], '/styles.css': ['styles.css', 'text/css; charset=utf-8'] };
function rateAllowed(key, limit, windowMs) {
  const now = Date.now(); const item = RATE.get(key);
  if (!item || now - item.start > windowMs) { RATE.set(key, { start: now, count: 1 }); return true; }
  item.count += 1; return item.count <= limit;
}
function publicUser(user) { return { id: user.id, name: user.name, email: user.email, role: user.role }; }
function productDto(row) { return { id: row.id, sku: row.sku, name: row.name, description: row.description, category: row.category, priceCents: row.price_cents, price: (row.price_cents / 100).toFixed(2), stock: row.stock, active: Boolean(row.active), createdAt: row.created_at, updatedAt: row.updated_at }; }
function orderDto(db, row) {
  const items = db.prepare('SELECT product_id AS productId, product_name AS productName, unit_price_cents AS unitPriceCents, quantity FROM order_items WHERE order_id = ?').all(row.id);
  return { id: row.id, totalCents: row.total_cents, total: (row.total_cents / 100).toFixed(2), status: row.status, paymentMethod: row.payment_method, createdAt: row.created_at, items };
}
function audit(db, actorId, action, entityType, entityId, metadata = {}) {
  db.prepare('INSERT INTO audit_logs(actor_user_id, action, entity_type, entity_id, metadata_json) VALUES (?, ?, ?, ?, ?)')
    .run(actorId, action, entityType, String(entityId), JSON.stringify(metadata));
}
function validProduct(body) {
  const sku = safeText(body.sku, 40).toUpperCase();
  const name = safeText(body.name, 120);
  const description = safeText(body.description, 2000);
  const category = safeText(body.category || 'General', 80);
  const priceCents = Number(body.priceCents);
  const stock = Number(body.stock);
  if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(sku) || name.length < 2 || !Number.isSafeInteger(priceCents) || priceCents < 0 || !Number.isInteger(stock) || stock < 0 || stock > 1000000) return null;
  return { sku, name, description, category, priceCents, stock };
}

export function createHandler({ db, env = process.env } = {}) {
  if (!db) throw new Error('A database instance is required');
  return async function handler(request, response) {
    setSecurityHeaders(response);
    const url = new URL(request.url, 'http://localhost'); const method = request.method || 'GET';
    const ip = request.socket.remoteAddress || 'unknown'; const auth = getSession(db, request); const user = auth?.user || null;
    if (!rateAllowed(`global:${ip}`, 240, 60_000)) return sendJson(response, 429, { error: 'Too many requests' });
    if (method === 'OPTIONS') return sendJson(response, 200, { status: 'ok' });
    const requireUser = () => { if (!user) { sendJson(response, 401, { error: 'Authentication required' }); return false; } return true; };
    const requireAdmin = () => { if (!requireUser()) return false; if (user.role !== 'admin') { sendJson(response, 403, { error: 'Administrator role required' }); return false; } return true; };
    const requireCsrf = () => { if (!csrfIsValid(request, auth?.session)) { sendJson(response, 403, { error: 'CSRF validation failed' }); return false; } return true; };

    try {
      if (method === 'GET' && url.pathname === '/api/health') return sendJson(response, 200, { status: 'ok', service: 'secure-commerce-api' });
      if (method === 'GET' && STATIC_FILES[url.pathname]) {
        const [filename, contentType] = STATIC_FILES[url.pathname];
        const body = await fs.readFile(path.join(PUBLIC_DIR, filename));
        response.writeHead(200, { 'content-type': contentType, 'cache-control': 'no-store' });
        return response.end(body);
      }

      if (method === 'POST' && url.pathname === '/api/auth/register') {
        if (!rateAllowed(`register:${ip}`, 5, 60 * 60_000)) return sendJson(response, 429, { error: 'Registration limit reached' });
        const body = await readJson(request); const name = safeText(body.name, 80); const email = safeText(body.email, 160).toLowerCase(); const password = String(body.password || '');
        if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) return sendJson(response, 400, { error: 'Provide a name, valid email, and password between 12 and 128 characters.' });
        try {
          const result = db.prepare('INSERT INTO users(name, email, password_hash) VALUES (?, ?, ?)').run(name, email, hashPassword(password));
          const newUser = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
          const session = createSession(db, newUser.id);
          return sendJson(response, 201, { user: publicUser(newUser) }, { 'set-cookie': sessionCookies(session, env.NODE_ENV === 'production') });
        } catch (error) { if (String(error.message).includes('UNIQUE')) return sendJson(response, 409, { error: 'Account already exists' }); throw error; }
      }

      if (method === 'POST' && url.pathname === '/api/auth/login') {
        if (!rateAllowed(`login:${ip}`, 8, 15 * 60_000)) return sendJson(response, 429, { error: 'Too many login attempts' });
        const body = await readJson(request); const email = safeText(body.email, 160).toLowerCase(); const password = String(body.password || '');
        const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!row || !verifyPassword(password, row.password_hash)) return sendJson(response, 401, { error: 'Email or password is incorrect' });
        const session = createSession(db, row.id);
        return sendJson(response, 200, { user: publicUser(row) }, { 'set-cookie': sessionCookies(session, env.NODE_ENV === 'production') });
      }
      if (method === 'GET' && url.pathname === '/api/auth/me') return user ? sendJson(response, 200, { user: publicUser(user) }) : sendJson(response, 401, { error: 'Authentication required' });
      if (method === 'POST' && url.pathname === '/api/auth/logout') {
        if (!requireUser() || !requireCsrf()) return;
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(auth.session.tokenHash);
        return sendJson(response, 200, { status: 'signed_out' }, { 'set-cookie': clearSessionCookies(env.NODE_ENV === 'production') });
      }

      if (method === 'GET' && url.pathname === '/api/products') {
        const q = safeText(url.searchParams.get('q'), 100); const category = safeText(url.searchParams.get('category'), 80);
        const where = ['active = 1']; const params = [];
        if (q) { where.push('(name LIKE ? OR description LIKE ? OR sku LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
        if (category) { where.push('category = ?'); params.push(category); }
        const rows = db.prepare(`SELECT * FROM products WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 100`).all(...params);
        return sendJson(response, 200, { products: rows.map(productDto) });
      }

      const productMatch = url.pathname.match(/^\/api\/products\/(\d+)$/);
      if (method === 'GET' && productMatch) {
        const row = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(Number(productMatch[1]));
        return row ? sendJson(response, 200, { product: productDto(row) }) : sendJson(response, 404, { error: 'Product not found' });
      }

      if (method === 'POST' && url.pathname === '/api/admin/products') {
        if (!requireAdmin() || !requireCsrf()) return;
        const product = validProduct(await readJson(request)); if (!product) return sendJson(response, 400, { error: 'Invalid product fields. Price must be integer cents and stock a non-negative integer.' });
        const result = db.prepare('INSERT INTO products(sku, name, description, category, price_cents, stock) VALUES (?, ?, ?, ?, ?, ?)')
          .run(product.sku, product.name, product.description, product.category, product.priceCents, product.stock);
        const row = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(result.lastInsertRowid));
        audit(db, user.id, 'product.created', 'product', row.id, { sku: row.sku });
        return sendJson(response, 201, { product: productDto(row) });
      }

      const adminProduct = url.pathname.match(/^\/api\/admin\/products\/(\d+)$/);
      if (adminProduct && method === 'PATCH') {
        if (!requireAdmin() || !requireCsrf()) return;
        const id = Number(adminProduct[1]); const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
        if (!existing) return sendJson(response, 404, { error: 'Product not found' });
        const body = await readJson(request);
        const merged = validProduct({ sku: body.sku ?? existing.sku, name: body.name ?? existing.name, description: body.description ?? existing.description, category: body.category ?? existing.category, priceCents: body.priceCents ?? existing.price_cents, stock: body.stock ?? existing.stock });
        if (!merged) return sendJson(response, 400, { error: 'Invalid product fields' });
        db.prepare('UPDATE products SET sku = ?, name = ?, description = ?, category = ?, price_cents = ?, stock = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
          .run(merged.sku, merged.name, merged.description, merged.category, merged.priceCents, merged.stock, id);
        audit(db, user.id, 'product.updated', 'product', id, { sku: merged.sku });
        return sendJson(response, 200, { product: productDto(db.prepare('SELECT * FROM products WHERE id = ?').get(id)) });
      }
      if (adminProduct && method === 'DELETE') {
        if (!requireAdmin() || !requireCsrf()) return;
        const id = Number(adminProduct[1]); const result = db.prepare('UPDATE products SET active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND active = 1').run(id);
        if (!result.changes) return sendJson(response, 404, { error: 'Product not found' });
        audit(db, user.id, 'product.archived', 'product', id);
        return sendJson(response, 200, { status: 'archived' });
      }

      if (method === 'GET' && url.pathname === '/api/cart') {
        if (!requireUser()) return;
        const items = db.prepare(`SELECT c.product_id AS productId, c.quantity, p.sku, p.name, p.price_cents AS priceCents, p.stock
          FROM cart_items c JOIN products p ON p.id = c.product_id WHERE c.user_id = ? AND p.active = 1 ORDER BY p.name`).all(user.id);
        const totalCents = items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
        return sendJson(response, 200, { items, totalCents, total: (totalCents / 100).toFixed(2) });
      }
      if (method === 'POST' && url.pathname === '/api/cart/items') {
        if (!requireUser() || !requireCsrf()) return;
        const body = await readJson(request); const productId = Number(body.productId); const quantity = Number(body.quantity);
        if (!Number.isInteger(productId) || productId < 1 || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return sendJson(response, 400, { error: 'productId and quantity (1-99) are required' });
        const product = db.prepare('SELECT id, stock, active FROM products WHERE id = ?').get(productId);
        if (!product || !product.active) return sendJson(response, 404, { error: 'Product not found' });
        if (quantity > product.stock) return sendJson(response, 409, { error: 'Requested quantity exceeds available stock' });
        db.prepare(`INSERT INTO cart_items(user_id, product_id, quantity) VALUES (?, ?, ?)
          ON CONFLICT(user_id, product_id) DO UPDATE SET quantity = excluded.quantity, updated_at = CURRENT_TIMESTAMP`).run(user.id, productId, quantity);
        return sendJson(response, 200, { status: 'cart_updated' });
      }
      const cartItem = url.pathname.match(/^\/api\/cart\/items\/(\d+)$/);
      if (method === 'DELETE' && cartItem) {
        if (!requireUser() || !requireCsrf()) return;
        db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(user.id, Number(cartItem[1]));
        return sendJson(response, 200, { status: 'removed' });
      }

      if (method === 'POST' && url.pathname === '/api/orders/checkout') {
        if (!requireUser() || !requireCsrf()) return;
        if (!rateAllowed(`checkout:${user.id}`, 5, 60_000)) return sendJson(response, 429, { error: 'Checkout rate limit reached' });
        db.exec('BEGIN IMMEDIATE');
        try {
          const items = db.prepare(`SELECT c.product_id, c.quantity, p.sku, p.name, p.price_cents, p.stock, p.active
            FROM cart_items c JOIN products p ON p.id = c.product_id WHERE c.user_id = ?`).all(user.id);
          if (!items.length) { db.exec('ROLLBACK'); return sendJson(response, 400, { error: 'Cart is empty' }); }
          for (const item of items) {
            if (!item.active || item.stock < item.quantity) throw Object.assign(new Error(`Insufficient stock for ${item.sku}`), { status: 409 });
          }
          const totalCents = items.reduce((sum, item) => sum + item.price_cents * item.quantity, 0);
          const orderResult = db.prepare('INSERT INTO orders(user_id, total_cents, payment_method) VALUES (?, ?, ?)').run(user.id, totalCents, 'demo');
          const orderId = Number(orderResult.lastInsertRowid);
          for (const item of items) {
            db.prepare('INSERT INTO order_items(order_id, product_id, product_name, unit_price_cents, quantity) VALUES (?, ?, ?, ?, ?)')
              .run(orderId, item.product_id, item.name, item.price_cents, item.quantity);
            db.prepare('UPDATE products SET stock = stock - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(item.quantity, item.product_id);
          }
          db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
          audit(db, user.id, 'order.created', 'order', orderId, { totalCents });
          db.exec('COMMIT');
          const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
          return sendJson(response, 201, { order: orderDto(db, order), payment: { mode: 'demo', message: 'No real payment was processed.' } });
        } catch (error) {
          try { db.exec('ROLLBACK'); } catch {}
          throw error;
        }
      }

      if (method === 'GET' && url.pathname === '/api/orders') {
        if (!requireUser()) return;
        const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
        return sendJson(response, 200, { orders: rows.map((row) => orderDto(db, row)) });
      }
      if (method === 'GET' && url.pathname === '/api/admin/orders') {
        if (!requireAdmin()) return;
        const rows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200').all();
        return sendJson(response, 200, { orders: rows.map((row) => ({ ...orderDto(db, row), userId: row.user_id })) });
      }
      const adminOrder = url.pathname.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
      if (method === 'PATCH' && adminOrder) {
        if (!requireAdmin() || !requireCsrf()) return;
        const id = Number(adminOrder[1]); const body = await readJson(request); const status = safeText(body.status, 20);
        if (!['processing', 'shipped', 'cancelled'].includes(status)) return sendJson(response, 400, { error: 'Unsupported order status' });
        db.exec('BEGIN IMMEDIATE');
        try {
          const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
          if (!order) { db.exec('ROLLBACK'); return sendJson(response, 404, { error: 'Order not found' }); }
          if (order.status === 'shipped' || order.status === 'cancelled') { db.exec('ROLLBACK'); return sendJson(response, 409, { error: 'This order can no longer change status' }); }
          if (status === 'cancelled') {
            const items = db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(id);
            for (const item of items) db.prepare('UPDATE products SET stock = stock + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(item.quantity, item.product_id);
          }
          db.prepare('UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(status, id);
          audit(db, user.id, 'order.status_changed', 'order', id, { from: order.status, to: status });
          db.exec('COMMIT');
          return sendJson(response, 200, { order: orderDto(db, db.prepare('SELECT * FROM orders WHERE id = ?').get(id)) });
        } catch (error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
      }
      if (method === 'GET' && url.pathname === '/api/admin/audit-logs') {
        if (!requireAdmin()) return;
        const rows = db.prepare(`SELECT a.id, a.action, a.entity_type AS entityType, a.entity_id AS entityId, a.metadata_json AS metadata, a.created_at AS createdAt, u.email AS actor
          FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id ORDER BY a.created_at DESC LIMIT 200`).all().map((row) => ({ ...row, metadata: JSON.parse(row.metadata) }));
        return sendJson(response, 200, { logs: rows });
      }
      return sendJson(response, 404, { error: 'Route not found' });
    } catch (error) {
      const status = Number(error.status) || 500;
      if (status >= 500) console.error(error);
      return sendJson(response, status, { error: status >= 500 ? 'Internal server error' : error.message });
    }
  };
}

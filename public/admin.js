const $ = (selector) => document.querySelector(selector);
let adminUser = null;
function readCookie(name) { return document.cookie.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1) || ''; }
async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && typeof options.body === 'string') headers.set('content-type', 'application/json');
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes((options.method || 'GET').toUpperCase())) headers.set('x-csrf-token', decodeURIComponent(readCookie('csrf')));
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function say(text, error = false) { $('#message').textContent = text; $('#message').style.color = error ? '#a23d3d' : '#3d638d'; }
function cell(row, value) { const td = document.createElement('td'); td.textContent = value ?? ''; row.append(td); return td; }
function table(headers, rows) {
  const table = document.createElement('table'); table.className = 'data-table';
  const thead = document.createElement('thead'); const headRow = document.createElement('tr');
  for (const heading of headers) { const th = document.createElement('th'); th.textContent = heading; headRow.append(th); }
  thead.append(headRow); const tbody = document.createElement('tbody');
  for (const rowData of rows) { const row = document.createElement('tr'); rowData(row); tbody.append(row); }
  table.append(thead, tbody); return table;
}
async function loadProducts() {
  const { products } = await api('/api/products');
  const rows = products.map((product) => (row) => {
    cell(row, product.sku); cell(row, product.name); cell(row, product.category); cell(row, `${(product.priceCents / 100).toFixed(2)}`); cell(row, product.stock);
    const actionCell = document.createElement('td'); const archive = document.createElement('button'); archive.className = 'button button-light small-button'; archive.textContent = 'Archive';
    archive.addEventListener('click', async () => { try { await api(`/api/admin/products/${product.id}`, { method: 'DELETE', body: '{}' }); say(`Archived ${product.sku}.`); await loadProducts(); } catch (e) { say(e.message, true); } }); actionCell.append(archive); row.append(actionCell);
  });
  $('#products').replaceChildren(table(['SKU', 'Product', 'Category', 'Price', 'Stock', 'Action'], rows));
}
async function loadOrders() {
  const { orders } = await api('/api/admin/orders');
  const rows = orders.map((order) => (row) => {
    cell(row, `#${order.id}`); cell(row, order.userId); cell(row, order.total); const statusCell = cell(row, ''); const badge = document.createElement('span'); badge.className = 'status'; badge.textContent = order.status; statusCell.append(badge);
    cell(row, order.items.map((item) => `${item.productName} x${item.quantity}`).join(', '));
    const actionCell = document.createElement('td');
    if (!['shipped', 'cancelled'].includes(order.status)) {
      const select = document.createElement('select'); select.innerHTML = '<option value="">Change status</option><option value="processing">Processing</option><option value="shipped">Shipped</option><option value="cancelled">Cancelled</option>';
      select.addEventListener('change', async () => { if (!select.value) return; try { await api(`/api/admin/orders/${order.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: select.value }) }); say(`Order #${order.id} updated.`); await loadOrders(); await loadProducts(); await loadAudit(); } catch (e) { say(e.message, true); } }); actionCell.append(select);
    }
    row.append(actionCell);
  });
  $('#orders').replaceChildren(table(['Order', 'Customer ID', 'Total', 'Status', 'Items', 'Update'], rows));
}
async function loadAudit() {
  const { logs } = await api('/api/admin/audit-logs');
  const rows = logs.map((log) => (row) => { cell(row, log.createdAt); cell(row, log.actor || 'system'); cell(row, log.action); cell(row, `${log.entityType} #${log.entityId}`); cell(row, JSON.stringify(log.metadata)); });
  $('#audit').replaceChildren(table(['Time', 'Actor', 'Action', 'Entity', 'Details'], rows));
}
async function refresh() { await Promise.all([loadProducts(), loadOrders(), loadAudit()]); }
function setState() {
  const signedIn = Boolean(adminUser && adminUser.role === 'admin');
  $('#identity').textContent = adminUser ? `${adminUser.name} · ${adminUser.role}` : 'Not signed in';
  $('#login-panel').classList.toggle('hidden', signedIn);
  $('#dashboard').classList.toggle('hidden', !signedIn);
  $('#logout').classList.toggle('hidden', !signedIn);
}
$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(event.currentTarget);
  try { const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: data.get('email'), password: data.get('password') }) }); adminUser = result.user; if (adminUser.role !== 'admin') { adminUser = null; setState(); throw new Error('This account does not have administrator access.'); } setState(); await refresh(); say('Administrator session started.'); }
  catch (e) { say(e.message, true); }
});
$('#logout').addEventListener('click', async () => { try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); adminUser = null; setState(); say('Signed out.'); } catch (e) { say(e.message, true); } });
$('#product-form').addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(event.currentTarget);
  try { await api('/api/admin/products', { method: 'POST', body: JSON.stringify({ sku: data.get('sku'), name: data.get('name'), category: data.get('category'), description: data.get('description'), priceCents: Number(data.get('priceCents')), stock: Number(data.get('stock')) }) }); event.currentTarget.reset(); say('Product created.'); await loadProducts(); await loadAudit(); }
  catch (e) { say(e.message, true); }
});
$('#refresh').addEventListener('click', async () => { try { await refresh(); say('Data refreshed.'); } catch (e) { say(e.message, true); } });
(async () => { try { const result = await api('/api/auth/me'); adminUser = result.user; if (adminUser.role !== 'admin') adminUser = null; } catch {} setState(); if (adminUser) { try { await refresh(); } catch (e) { say(e.message, true); } } })();

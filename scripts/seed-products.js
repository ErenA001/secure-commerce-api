import { createDatabase } from '../src/database.js';
const db = createDatabase();
const products = [
  ['KEYBOARD-001', 'Mechanical Keyboard', 'Compact mechanical keyboard for a desk setup.', 'Accessories', 7999, 24],
  ['MOUSE-001', 'Wireless Mouse', 'Ergonomic wireless mouse with adjustable DPI.', 'Accessories', 3499, 40],
  ['STAND-001', 'Aluminium Laptop Stand', 'Adjustable aluminium stand for laptops.', 'Workspace', 4299, 18],
];
try {
  const insert = db.prepare('INSERT OR IGNORE INTO products(sku, name, description, category, price_cents, stock) VALUES (?, ?, ?, ?, ?, ?)');
  for (const product of products) insert.run(...product);
  console.log('Demo products seeded (existing SKUs are left unchanged).');
} finally { db.close(); }

import { createDatabase } from '../src/database.js';
import { hashPassword } from '../src/security.js';

const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = String(process.env.ADMIN_PASSWORD || '');
const name = String(process.env.ADMIN_NAME || 'Store Administrator').trim();
if (!email || !password || password.length < 16 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Set ADMIN_EMAIL, ADMIN_PASSWORD (at least 16 characters), and optionally ADMIN_NAME.');
  process.exit(1);
}
const db = createDatabase();
try {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(existing.id);
    console.log(`Promoted existing account ${email} to admin.`);
  } else {
    db.prepare("INSERT INTO users(name, email, password_hash, role) VALUES (?, ?, ?, 'admin')").run(name, email, hashPassword(password));
    console.log(`Created admin account ${email}.`);
  }
} finally { db.close(); }

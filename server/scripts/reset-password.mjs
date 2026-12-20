// Generates an UPDATE statement that resets an existing user's password.
// Matches the Worker's PBKDF2 scheme exactly (util.js hashPassword): SHA-256,
// 100000 iterations, 256-bit output, base64url with no padding.
//
// Usage:
//   node scripts/reset-password.mjs me@example.com "NewPass123" > reset.sql
//   npx wrangler d1 execute kaunta --remote --file reset.sql
//   (delete reset.sql afterwards — it contains the new hash)
//
// Prints a single quoted UPDATE — safe to pass to --file.

import { randomBytes } from 'node:crypto';

const enc = new TextEncoder();
const b64u = (buf) => Buffer.from(buf).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const email = (process.argv[2] || '').trim().toLowerCase();
const password = process.argv[3] || '';

if (!email || !password) {
  console.error('usage: node scripts/reset-password.mjs <email> <new_password>');
  process.exit(1);
}
if (password.length < 6) {
  console.error('password must be at least 6 characters (app rule)');
  process.exit(1);
}

const salt = b64u(randomBytes(16));
const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits(
  { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' },
  key,
  256
);
const passHash = b64u(bits);

const esc = (s) => s.replace(/'/g, "''");

console.log(
  `UPDATE users SET pass_hash = '${esc(passHash)}', pass_salt = '${esc(salt)}' ` +
  `WHERE email = '${esc(email)}' AND role = 'admin';`
);

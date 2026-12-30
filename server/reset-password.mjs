// Admin password reset (local, trusted-machine use only).
// Usage: node server/reset-password.mjs <email> <new-password>
// Revokes every session for the account after resetting.
import { store, saveStore, hashPassword } from './app-server.mjs';

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error('Usage: node server/reset-password.mjs <email> <new-password>');
  process.exit(1);
}
if (password.length < 10) {
  console.error('Password must be at least 10 characters.');
  process.exit(1);
}
const user = store.users.find((u) => u.email === String(email).trim().toLowerCase());
if (!user) {
  console.error(`No account found for ${email}.`);
  process.exit(1);
}
user.passwordHash = hashPassword(password);
for (const [hash, session] of Object.entries(store.sessions)) {
  if (session.userId === user.id) delete store.sessions[hash];
}
saveStore();
console.log(`Password updated for ${user.email}. All sessions for this account were revoked.`);

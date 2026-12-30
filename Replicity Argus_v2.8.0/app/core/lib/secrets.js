'use strict';
// API-key storage format. Keys never leave the main process; the renderer only learns whether one is set.
//   v0.2: { v: 2, enc: 'os' | 'basic' | 'plain', backend, data: base64 }
//         'os'    safeStorage with an OS secret store (Windows DPAPI, macOS Keychain, Linux Secret Service/KWallet)
//         'basic' safeStorage on Linux without a keyring: obfuscation only (the Settings screen warns)
//         'plain' no safeStorage at all (should not happen in Electron; kept for completeness)
//   v0.1: a base64 string of safeStorage.encryptString(key), or of the plain key when encryption was unavailable.
function encode(safeStorage, value, info) {
  if (!value) return null;
  if (info && info.available) return { v: 2, enc: info.weak ? 'basic' : 'os', backend: info.backend || process.platform, data: safeStorage.encryptString(value).toString('base64') };
  return { v: 2, enc: 'plain', data: Buffer.from(value).toString('base64') };
}
function decode(safeStorage, stored) {
  if (!stored) return '';
  if (typeof stored === 'object' && stored.v === 2) {
    try { return stored.enc === 'plain' ? Buffer.from(stored.data, 'base64').toString() : safeStorage.decryptString(Buffer.from(stored.data, 'base64')); } catch { return ''; }
  }
  try { if (safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(String(stored), 'base64')); } catch { /* not encrypted: v0.1 plain fallback */ }
  const plain = Buffer.from(String(stored), 'base64').toString();
  // Only accept something that looks like an API key (Anthropic sk-ant-…, TomTom 32-character keys).
  return /^[A-Za-z0-9_\-.:+/=]{16,}$/.test(plain) ? plain : '';
}
module.exports = { encode, decode };

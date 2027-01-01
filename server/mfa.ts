import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const recoveryAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const encodeBase32 = (value: Buffer) => {
  let bits = 0;
  let buffer = 0;
  let output = '';
  for (const byte of value) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += base32Alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += base32Alphabet[(buffer << (5 - bits)) & 31];
  return output;
};

export const decodeBase32 = (value: string) => {
  const normalized = value.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  let bits = 0;
  let buffer = 0;
  const output: number[] = [];
  for (const character of normalized) {
    const index = base32Alphabet.indexOf(character);
    if (index < 0) throw new Error('Secret Base32 invalide.');
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
};

export const generateMfaSecret = () => encodeBase32(randomBytes(20));

export const createTotp = (secret: string, time = Date.now(), step = 30, digits = 6) => {
  const counter = Math.floor(time / 1000 / step);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', decodeBase32(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const value = (digest.readUInt32BE(offset) & 0x7fffffff) % (10 ** digits);
  return String(value).padStart(digits, '0');
};

export const verifyTotp = (secret: string, code: string, time = Date.now(), window = 1) => {
  const normalized = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  const expected = Buffer.from(normalized);
  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = Buffer.from(createTotp(secret, time + offset * 30000));
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) return true;
  }
  return false;
};

export const buildOtpAuthUrl = (email: string, secret: string, issuer = 'FactuFacile') => {
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${email}`)}?${params}`;
};

export const generateRecoveryCodes = (count = 8) => Array.from({ length: count }, () => {
  const raw = Array.from(randomBytes(16), (byte) => recoveryAlphabet[byte & 31]).join('');
  return raw.match(/.{4}/g)!.join('-');
});

export const normalizeRecoveryCode = (code: string) => {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length !== 16 || [...normalized].some((character) => !recoveryAlphabet.includes(character))) throw new Error('Code de récupération invalide.');
  return normalized;
};

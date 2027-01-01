import { describe, expect, it } from 'vitest';
import { decryptSmtpPassword, encryptSmtpPassword, readSmtpCredentialsKey } from '../server/secret-crypto';

const key = Buffer.alloc(32, 11);

describe('chiffrement du secret SMTP', () => {
  it('chiffre avec AES-256-GCM et un IV aléatoire', () => {
    const first = encryptSmtpPassword('mot-de-passe-de-test', key);
    const second = encryptSmtpPassword('mot-de-passe-de-test', key);
    expect(first.iv).toHaveLength(16);
    expect(first.tag).toHaveLength(24);
    expect(first.ciphertext).not.toBe(second.ciphertext);
    expect(first.iv).not.toBe(second.iv);
    expect(JSON.stringify(first)).not.toContain('mot-de-passe-de-test');
    expect(decryptSmtpPassword(first, key)).toBe('mot-de-passe-de-test');
  });

  it('refuse une altération, une mauvaise clé et un autre contexte', () => {
    const secret = encryptSmtpPassword('secret-de-test', key);
    const tampered = { ...secret, ciphertext: `${secret.ciphertext.slice(0, -2)}AA` };
    expect(() => decryptSmtpPassword(tampered, key)).toThrow(/illisible|clé incorrecte/);
    expect(() => decryptSmtpPassword(secret, Buffer.alloc(32, 12))).toThrow(/illisible|clé incorrecte/);
    expect(() => decryptSmtpPassword(secret, key, 'another-company')).toThrow(/illisible|clé incorrecte/);
  });

  it('exige une clé base64 distincte de 32 octets', () => {
    expect(readSmtpCredentialsKey(key.toString('base64'))).toEqual(key);
    expect(() => readSmtpCredentialsKey('')).toThrow(/requis/);
    expect(() => readSmtpCredentialsKey('courte')).toThrow(/32 octets/);
    expect(() => readSmtpCredentialsKey('!!!')).toThrow(/32 octets/);
  });
});

import { describe, expect, it } from 'vitest';
import { buildOtpAuthUrl, createTotp, decodeBase32, generateMfaSecret, generateRecoveryCodes, normalizeRecoveryCode, verifyTotp } from '../server/mfa';
import { decryptSecret, encryptSecret } from '../server/secret-crypto';

const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('MFA TOTP et récupération', () => {
  it('reproduit les vecteurs RFC 6238 SHA-1', () => {
    const vectors = [
      [59000, '287082'],
      [1111111109000, '081804'],
      [1111111111000, '050471'],
      [1234567890000, '005924'],
      [2000000000000, '279037'],
      [20000000000000, '353130'],
    ] as const;
    for (const [time, expected] of vectors) expect(createTotp(rfcSecret, time)).toBe(expected);
    expect(verifyTotp(rfcSecret, '287082', 59000)).toBe(true);
    expect(verifyTotp(rfcSecret, '287082', 89000)).toBe(true);
    expect(verifyTotp(rfcSecret, '287082', 119000)).toBe(false);
    expect(verifyTotp(rfcSecret, 'abc', 59000)).toBe(false);
  });

  it('génère un secret Base32 et une URL otpauth sans service externe', () => {
    const secret = generateMfaSecret();
    expect(secret).toHaveLength(32);
    expect(decodeBase32(secret)).toHaveLength(20);
    const url = buildOtpAuthUrl('owner@example.test', secret);
    expect(url).toContain('otpauth://totp/');
    expect(url).toContain(`secret=${secret}`);
    expect(url).toContain('issuer=FactuFacile');
    expect(url).toContain(encodeURIComponent('FactuFacile:owner@example.test'));
  });

  it('génère des codes de récupération uniques et normalise leur saisie', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}$/);
      expect(normalizeRecoveryCode(code.toLowerCase())).toHaveLength(16);
    }
    expect(() => normalizeRecoveryCode('court')).toThrow(/invalide/);
  });

  it('lie le secret chiffré à son utilisateur', () => {
    const key = Buffer.alloc(32, 23);
    const encrypted = encryptSecret('secret-mfa', key, 'factufacile-mfa-v1:user-1');
    expect(decryptSecret(encrypted, key, 'factufacile-mfa-v1:user-1', 'invalide')).toBe('secret-mfa');
    expect(() => decryptSecret(encrypted, key, 'factufacile-mfa-v1:user-2', 'invalide')).toThrow('invalide');
  });
});

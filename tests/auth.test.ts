import { describe, expect, it } from 'vitest';
import { hashPassword, hashToken, validateCredentials, verifyPassword } from '../server/auth';

describe('sécurité des comptes', () => {
  it('hache les mots de passe avec un sel unique et vérifie le bon secret', async () => {
    const first = await hashPassword('Test-Password-2026!');
    const second = await hashPassword('Test-Password-2026!');
    expect(first).not.toBe(second);
    expect(first.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(await verifyPassword('Test-Password-2026!', first)).toBe(true);
    expect(await verifyPassword('mot-de-passe-incorrect', first)).toBe(false);
  });

  it('rejette les formats de hash invalides', async () => {
    expect(await verifyPassword('Test-Password-2026!', 'invalid')).toBe(false);
  });

  it('empreinte les jetons de session sans les stocker en clair', () => {
    expect(hashToken('session-secret')).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken('session-secret')).not.toContain('session-secret');
  });

  it('valide les identifiants et la longueur des mots de passe', () => {
    expect(validateCredentials('Camille', 'camille@example.com', 'Test-Password-2026!')).toBe('');
    expect(validateCredentials('', 'camille@example.com', 'Test-Password-2026!')).toContain('nom');
    expect(validateCredentials('Camille', 'invalide', 'Test-Password-2026!')).toContain('e-mail');
    expect(validateCredentials('Camille', 'camille@example.com', 'court')).toContain('12');
  });
});

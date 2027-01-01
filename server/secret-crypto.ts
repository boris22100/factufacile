import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  tag: string;
}

export type EncryptedSmtpSecret = EncryptedSecret;

const smtpAad = (companyId: string) => `factufacile-smtp-password-v1:${companyId}`;

const readKey = (value: string | undefined, name: string, requiredMessage: string) => {
  if (!value) throw new Error(requiredMessage);
  let key: Buffer;
  try {
    key = Buffer.from(value, 'base64');
  } catch {
    throw new Error(`${name} doit être une clé base64 de 32 octets.`);
  }
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) throw new Error(`${name} doit être une clé base64 de 32 octets.`);
  return key;
};

export const readSmtpCredentialsKey = (value = process.env.SMTP_CREDENTIALS_KEY) => readKey(value, 'SMTP_CREDENTIALS_KEY', 'SMTP_CREDENTIALS_KEY est requis pour chiffrer le mot de passe SMTP.');
export const readMfaCredentialsKey = (value = process.env.MFA_CREDENTIALS_KEY) => readKey(value, 'MFA_CREDENTIALS_KEY', 'MFA_CREDENTIALS_KEY est requis pour chiffrer le secret MFA.');

export const encryptSecret = (value: string, key: Buffer, context: string): EncryptedSecret => {
  if (key.length !== 32) throw new Error('La clé de chiffrement doit contenir 32 octets.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
};

export const decryptSecret = (secret: EncryptedSecret, key: Buffer, context: string, errorMessage: string) => {
  if (key.length !== 32) throw new Error('La clé de chiffrement doit contenir 32 octets.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(secret.iv, 'base64'));
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(Buffer.from(secret.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(secret.ciphertext, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error(errorMessage);
  }
};

export const encryptSmtpPassword = (password: string, key: Buffer, companyId = 'default'): EncryptedSmtpSecret => encryptSecret(password, key, smtpAad(companyId));

export const decryptSmtpPassword = (secret: EncryptedSmtpSecret, key: Buffer, companyId = 'default') => decryptSecret(secret, key, smtpAad(companyId), 'Le secret SMTP est illisible ou la clé est incorrecte.');

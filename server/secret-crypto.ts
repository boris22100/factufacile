import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface EncryptedSmtpSecret {
  ciphertext: string;
  iv: string;
  tag: string;
}

const aad = (companyId: string) => `factufacile-smtp-password-v1:${companyId}`;

export const readSmtpCredentialsKey = (value = process.env.SMTP_CREDENTIALS_KEY) => {
  if (!value) throw new Error('SMTP_CREDENTIALS_KEY est requis pour chiffrer le mot de passe SMTP.');
  let key: Buffer;
  try {
    key = Buffer.from(value, 'base64');
  } catch {
    throw new Error('SMTP_CREDENTIALS_KEY doit être une clé base64 de 32 octets.');
  }
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) throw new Error('SMTP_CREDENTIALS_KEY doit être une clé base64 de 32 octets.');
  return key;
};

export const encryptSmtpPassword = (password: string, key: Buffer, companyId = 'default'): EncryptedSmtpSecret => {
  if (key.length !== 32) throw new Error('La clé SMTP doit contenir 32 octets.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad(companyId), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
};

export const decryptSmtpPassword = (secret: EncryptedSmtpSecret, key: Buffer, companyId = 'default') => {
  if (key.length !== 32) throw new Error('La clé SMTP doit contenir 32 octets.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(secret.iv, 'base64'));
    decipher.setAAD(Buffer.from(aad(companyId), 'utf8'));
    decipher.setAuthTag(Buffer.from(secret.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(secret.ciphertext, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Le secret SMTP est illisible ou la clé est incorrecte.');
  }
};

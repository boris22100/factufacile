import { startFakeSmtpServer } from './helpers/fake-smtp-server';
import { describe, expect, it } from 'vitest';
import { sendSmtpMail, smtpConfigFromEnv, type SmtpConfig } from '../server/smtp';

const config = (port: number, overrides: Partial<SmtpConfig> = {}): SmtpConfig => ({
  host: '127.0.0.1',
  port,
  secure: false,
  startTls: false,
  user: '',
  password: '',
  from: 'sender@example.test',
  fromName: 'FactuFacile',
  heloName: 'test.local',
  timeoutMs: 5000,
  ...overrides,
});

describe('client SMTP loopback', () => {
  it('envoie un message UTF-8 et échappe les points sans réseau externe', async () => {
    const server = await startFakeSmtpServer();
    try {
      const subject = 'Relance facture FAC-1 – Atelier';
      const messageId = await sendSmtpMail(config(server.port), { to: 'client@example.test', subject, text: 'Bonjour,\r\n.point à échapper\r\nMerci.', messageId: 'message-test', date: new Date('2027-01-01T00:00:00Z') });
      expect(messageId).toBe('message-test');
      expect(server.commands.some((line) => line === 'MAIL FROM:<sender@example.test>')).toBe(true);
      expect(server.commands.some((line) => line === 'RCPT TO:<client@example.test>')).toBe(true);
      expect(server.commands.at(-1)).toBe('QUIT');
      const message = server.messages[0];
      expect(message).toContain('Message-ID: <message-test@example.test>');
      expect(message).toContain('\r\n..point à échapper\r\n');
      const subjectLine = message.split('\r\n').find((line) => line.startsWith('Subject: '))!;
      const encoded = subjectLine.match(/B\?([^?]+)\?=/)![1];
      expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe(subject);
    } finally {
      await server.close();
    }
  });

  it('authentifie avec AUTH PLAIN', async () => {
    const server = await startFakeSmtpServer('plain');
    try {
      await sendSmtpMail(config(server.port, { user: 'user-test', password: 'password-test' }), { to: 'client@example.test', subject: 'Test', text: 'Test' });
      const auth = server.commands.find((line) => line.startsWith('AUTH PLAIN '))!;
      const token = auth.slice('AUTH PLAIN '.length);
      expect(Buffer.from(token, 'base64').toString('utf8')).toBe('\0user-test\0password-test');
    } finally {
      await server.close();
    }
  });

  it('authentifie avec AUTH LOGIN', async () => {
    const server = await startFakeSmtpServer('login');
    try {
      await sendSmtpMail(config(server.port, { user: 'user-test', password: 'password-test' }), { to: 'client@example.test', subject: 'Test', text: 'Test' });
      const authIndex = server.commands.findIndex((line) => line === 'AUTH LOGIN');
      expect(Buffer.from(server.commands[authIndex + 1], 'base64').toString('utf8')).toBe('user-test');
      expect(Buffer.from(server.commands[authIndex + 2], 'base64').toString('utf8')).toBe('password-test');
    } finally {
      await server.close();
    }
  });

  it('refuse le SMTP distant sans TLS et les destinataires invalides', async () => {
    expect(() => smtpConfigFromEnv({ SMTP_HOST: 'smtp.example.com', SMTP_STARTTLS: 'false', SMTP_FROM: 'sender@example.test' })).toThrow('STARTTLS est requis');
    await expect(sendSmtpMail(config(1), { to: 'client@example.test\r\nBcc: other@example.test', subject: 'Test', text: 'Test' })).rejects.toThrow('adresse e-mail valide');
  });
});

import { once } from 'node:events';
import net, { type AddressInfo, type Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { sendSmtpMail, smtpConfigFromEnv, type SmtpConfig } from '../server/smtp';

const startServer = async (auth: 'plain' | 'login' | null = null) => {
  const commands: string[] = [];
  const messages: string[] = [];
  const sockets = new Set<Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let buffer = '';
    let dataMode = false;
    let loginStep = 0;
    socket.write('220 fake ESMTP ready\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (true) {
        if (dataMode) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          messages.push(buffer.slice(0, end));
          buffer = buffer.slice(end + 5);
          dataMode = false;
          socket.write('250 OK queued\r\n');
          continue;
        }
        const end = buffer.indexOf('\r\n');
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        commands.push(line);
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO')) {
          if (auth === 'plain') socket.write('250-fake\r\n250-AUTH PLAIN\r\n250 OK\r\n');
          else if (auth === 'login') socket.write('250-fake\r\n250-AUTH LOGIN\r\n250 OK\r\n');
          else socket.write('250 fake\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) socket.write('235 Authenticated\r\n');
        else if (upper === 'AUTH LOGIN') { loginStep = 1; socket.write('334 Username\r\n'); }
        else if (loginStep === 1) { loginStep = 2; socket.write('334 Password\r\n'); }
        else if (loginStep === 2) { loginStep = 0; socket.write('235 Authenticated\r\n'); }
        else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) socket.write('250 OK\r\n');
        else if (upper === 'DATA') { dataMode = true; socket.write('354 End data with CRLF.CRLF\r\n'); }
        else if (upper === 'QUIT') { socket.write('221 Bye\r\n'); socket.end(); }
        else socket.write('250 OK\r\n');
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    port: (server.address() as AddressInfo).port,
    commands,
    messages,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
};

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
    const server = await startServer();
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
    const server = await startServer('plain');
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
    const server = await startServer('login');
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

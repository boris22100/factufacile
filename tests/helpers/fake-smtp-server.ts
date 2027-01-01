import { once } from 'node:events';
import net, { type AddressInfo, type Socket } from 'node:net';

export const startFakeSmtpServer = async (auth: 'plain' | 'login' | null = null) => {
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

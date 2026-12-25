// Fecho gracioso: em cada publicação o Render manda SIGTERM à versão antiga. Corre o servidor num processo à parte.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';

let child: ChildProcess | undefined;
const sockets: net.Socket[] = [];
afterEach(() => {
  child?.kill('SIGKILL');
  for (const socket of sockets.splice(0)) socket.destroy();
});

async function freePort(): Promise<number> {
  const probe = net.createServer().listen(0);
  await once(probe, 'listening');
  const { port } = probe.address() as net.AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

async function startServer(port: number): Promise<ChildProcess> {
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let output = '';
  server.stdout.on('data', (data: Buffer) => (output += data.toString()));
  await expect.poll(() => output, { timeout: 10_000 }).toContain('API StudentOS em');
  return server;
}

/** Ligação em bruto, para enviar um pedido aos bocados; junta tudo o que o servidor responde. */
async function open(port: number) {
  const socket = net.connect(port, 'localhost');
  sockets.push(socket);
  let received = '';
  socket.on('data', (data) => (received += data.toString()));
  socket.on('error', () => {});
  await once(socket, 'connect');
  return { socket, received: () => received };
}

const accepts = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = net.connect(port, 'localhost', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
  });

it('com SIGTERM deixa de aceitar pedidos, acaba o que está a meio e sai com código 0', async () => {
  const port = await freePort();
  child = await startServer(port);
  const exited = once(child, 'exit');

  // Uma ligação já servida e aberta (keep-alive), como as do proxy do Render: não pode segurar o fecho.
  const idle = await open(port);
  idle.socket.write('GET /api/health HTTP/1.1\r\nHost: localhost\r\n\r\n');
  await expect.poll(idle.received).toContain('{"status":"ok"}');

  // Um login a meio do envio: ainda falta metade do corpo e a consulta à base de dados.
  const body = JSON.stringify({ email: 'ninguem@exemplo.pt', password: 'uma-palavra-passe-segura' });
  const login = await open(port);
  login.socket.write(
    `POST /api/auth/login HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body.slice(0, 10)}`,
  );
  await new Promise((r) => setTimeout(r, 100));

  child.kill('SIGTERM');
  await expect.poll(() => accepts(port)).toBe(false);
  login.socket.write(body.slice(10));
  const finishing = Date.now();

  expect(await exited).toEqual([0, null]);
  // A ligação do login também fica aberta depois da resposta: sem a fechar, o servidor esperava 5 s por ela.
  expect(Date.now() - finishing).toBeLessThan(3000);
  expect(login.received()).toContain('HTTP/1.1 401');
  expect(login.received()).toContain('INVALID_CREDENTIALS');
}, 15_000);

// O corpo dos pedidos às rotas privadas só é lido depois da sessão: um pedido anónimo não gasta memória do servidor.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { registerUser, resetDb } from './helpers.js';

let server: http.Server;
let cookie: string[];

beforeAll(async () => {
  await resetDb();
  ({ cookie } = await registerUser('ana'));
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

/** Anuncia um corpo de `bytes` e não o envia: só há resposta se o servidor não ficar à espera dele. */
function announceBody(path: string, bytes: number): Promise<number | 'sem resposta'> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      port: (server.address() as AddressInfo).port,
      path,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': bytes },
    });
    const timer = setTimeout(() => finish('sem resposta'), 1000);
    const finish = (result: number | 'sem resposta') => {
      clearTimeout(timer);
      req.on('error', () => {}); // fechar a meio do corpo dá erro no cliente, e é o esperado
      req.destroy();
      resolve(result);
    };
    req.once('response', (res) => finish(res.statusCode!));
    req.once('error', reject);
    req.flushHeaders();
  });
}

describe('sem sessão', () => {
  it.each(['/api/imports', '/api/documents', '/api/tasks', '/api/rota-inexistente'])(
    'POST %s responde 401 sem ler o corpo',
    async (path) => {
      expect(await announceBody(path, 90_000)).toBe(401);
    },
  );

  it('um corpo inválido ou grande demais também dá 401 (e não um erro do conteúdo nem uma ligação cortada)', async () => {
    // Com fetch, que mantém a ligação como o browser: o supertest pede para a fechar e cortava o envio a meio.
    const url = `http://localhost:${(server.address() as AddressInfo).port}/api/imports`;
    const send = (body: string) =>
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    expect((await send('{')).status).toBe(401);
    for (let i = 0; i < 5; i++) {
      expect((await send(JSON.stringify({ content: 'a'.repeat(2_100_000) }))).status).toBe(401);
    }
  });
});

describe('os limites por rota mantêm-se', () => {
  const post = (path: string, bytes: number, withSession = true) =>
    request(app)
      .post(path)
      .set('Cookie', withSession ? cookie : [])
      .send({ content: 'a'.repeat(bytes) });

  it('100 KB em geral, também na entrada', async () => {
    expect((await post('/api/tasks', 90_000)).status).toBe(400);
    expect((await post('/api/tasks', 110_000)).status).toBe(413);
    expect((await post('/api/auth/login', 110_000, false)).status).toBe(413);
  });

  it('2 MB só ao enviar uma importação', async () => {
    expect((await post('/api/imports', 1_900_000)).status).toBe(400);
    expect((await post('/api/imports', 2_100_000)).status).toBe(413);
    expect((await post('/api/imports/abc/confirm', 110_000)).status).toBe(413);
  });
});

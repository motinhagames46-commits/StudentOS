import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accountLimiter,
  credentialLimiter,
  generalLimiter,
  isCloudflareIp,
  loginLimiter,
  loginLimits,
  loginSlowdown,
  registerLimiter,
} from '../src/lib/rate-limit.js';
import { requestId } from '../src/middleware/errors.js';

// Os limitadores estão desligados nos outros testes; aqui são testados numa app mínima com limites baixos.
function appWith(limiter: express.RequestHandler | express.RequestHandler[], status: number | (() => number) = 200) {
  const app = express();
  // Como em produção: req.ip é quem ligou ao proxy (último X-Forwarded-For).
  app.set('trust proxy', 1);
  app.use(requestId);
  app.use(express.json());
  // Nos testes, a «sessão» vem num cabeçalho (o accountLimiter usa req.userId, definido pelo requireAuth).
  app.use((req, _res, next) => {
    req.userId = Number(req.get('x-user') ?? 0);
    next();
  });
  app.use(limiter);
  app.post('/x', (_req, res) => {
    const code = typeof status === 'function' ? status() : status;
    res.status(code).json({ ok: code < 400 });
  });
  return app;
}

describe('limites de pedidos (secção 12.3)', () => {
  it('o limite geral responde 429 em JSON, em português e com requestId', async () => {
    const app = appWith(generalLimiter(2));
    await request(app).post('/x');
    await request(app).post('/x');
    const res = await request(app).post('/x');
    expect(res.status).toBe(429);
    expect(res.body.error).toMatchObject({
      code: 'TOO_MANY_REQUESTS',
      message: expect.stringMatching(/Demasiados pedidos/),
    });
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('o limite de credenciais só conta tentativas falhadas', async () => {
    const ok = appWith(credentialLimiter(1), 200);
    for (let i = 0; i < 3; i++) expect((await request(ok).post('/x')).status).toBe(200);

    const failing = appWith(credentialLimiter(1), 400);
    expect((await request(failing).post('/x')).status).toBe(400);
    const blocked = await request(failing).post('/x');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toMatch(/Demasiadas tentativas/);
  });

  it('o IP vem do CF-Connecting-IP só quando o pedido chega pela Cloudflare', async () => {
    const app = appWith(generalLimiter(1));
    const viaCloudflare = (ip: string) =>
      request(app).post('/x').set('X-Forwarded-For', '104.16.0.1').set('CF-Connecting-IP', ip);
    expect((await viaCloudflare('203.0.113.7')).status).toBe(200);
    expect((await viaCloudflare('203.0.113.7')).status).toBe(429);
    expect((await viaCloudflare('198.51.100.9')).status).toBe(200);
  });

  it('de outra origem, um CF-Connecting-IP inventado é ignorado (não serve para fugir ao limite)', async () => {
    const app = appWith(generalLimiter(1));
    const direct = (fake: string) =>
      request(app).post('/x').set('X-Forwarded-For', '192.0.2.10').set('CF-Connecting-IP', fake);
    expect((await direct('203.0.113.1')).status).toBe(200);
    expect((await direct('203.0.113.2')).status).toBe(429);
  });

  it('reconhece as gamas da Cloudflare (IPv4, IPv6 e IPv4 mapeado)', () => {
    expect(isCloudflareIp('104.16.0.1')).toBe(true);
    expect(isCloudflareIp('::ffff:172.64.1.1')).toBe(true);
    expect(isCloudflareIp('2606:4700::1111')).toBe(true);
    expect(isCloudflareIp('192.0.2.10')).toBe(false);
    expect(isCloudflareIp('2001:db8::1')).toBe(false);
    expect(isCloudflareIp('não é um ip')).toBe(false);
    expect(isCloudflareIp(undefined)).toBe(false);
  });

  it('criar contas conta também os registos bem-sucedidos', async () => {
    const app = appWith(registerLimiter(2), 201);
    expect((await request(app).post('/x')).status).toBe(201);
    expect((await request(app).post('/x')).status).toBe(201);
    const blocked = await request(app).post('/x');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toMatch(/demasiadas contas/);
  });

  it('logins falhados contam por IP e email: os erros de um colega não bloqueiam os outros', async () => {
    const app = appWith(loginLimiter(1), 401);
    const login = (email: string) => request(app).post('/x').send({ email, password: 'errada' });
    expect((await login('ana@exemplo.pt')).status).toBe(401);
    expect((await login(' ANA@exemplo.pt ')).status).toBe(429);
    expect((await login('rui@exemplo.pt')).status).toBe(401);
  });

  it('o limite por conta conta por utilizador, não pelo IP partilhado', async () => {
    const app = appWith(accountLimiter(1));
    const as = (user: number) => request(app).post('/x').set('x-user', String(user));
    expect((await as(1)).status).toBe(200);
    expect((await as(1)).status).toBe(429);
    expect((await as(2)).status).toBe(200);
  });

  describe('logins falhados por email, de qualquer IP (abranda, não bloqueia)', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('depois de falhas de muitos IPs, o dono da conta pode insistir e entra ao fim de segundos', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: 0 });
      let status = 401;
      const app = appWith(loginLimits(), () => status);
      const login = (ip: string) =>
        request(app).post('/x').set('X-Forwarded-For', ip).send({ email: 'ana@exemplo.pt', password: 'x' });
      for (let i = 1; i <= 10; i++) expect((await login(`192.0.2.${i}`)).status).toBe(401);
      // A dona insiste mais vezes do que o limite por IP + email: nada disto conta como tentativa falhada dela.
      status = 200;
      for (let i = 0; i < 12; i++) {
        const res = await login('198.51.100.7');
        expect(res.status).toBe(429);
        expect(res.body.error.message).toMatch(/Espera alguns segundos/);
        expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(5);
      }
      vi.setSystemTime(5000);
      expect((await login('198.51.100.7')).status).toBe(200);
    });

    function slowApp(status: () => number) {
      let clock = 0;
      const app = appWith(
        loginSlowdown({ freeFailures: 2, baseDelayMs: 1000, maxDelayMs: 4000, now: () => clock }),
        status,
      );
      let n = 0;
      // Cada tentativa vem de um IP diferente: o limite por IP + email não a apanharia.
      const login = (email = 'ana@exemplo.pt') =>
        request(app).post('/x').set('X-Forwarded-For', `192.0.2.${++n}`).send({ email, password: 'x' });
      return { login, tick: (ms: number) => (clock += ms) };
    }

    it('as primeiras falhas passam; depois, uma tentativa por intervalo a dobrar até ao máximo', async () => {
      const { login, tick } = slowApp(() => 401);
      expect((await login()).status).toBe(401);
      expect((await login()).status).toBe(401);
      // 2.ª falha: a próxima só daqui a 1 s
      const early = await login(' ANA@exemplo.pt ');
      expect(early.status).toBe(429);
      expect(early.headers['retry-after']).toBe('1');
      expect(early.body.error.message).toMatch(/Espera alguns segundos/);
      // Outro email não é afetado.
      expect((await login('rui@exemplo.pt')).status).toBe(401);
      tick(1000);
      expect((await login()).status).toBe(401);
      expect((await login()).status).toBe(429);
      tick(1999);
      expect((await login()).status).toBe(429);
      tick(1);
      expect((await login()).status).toBe(401);
      tick(4000);
      expect((await login()).status).toBe(401);
      // Nunca mais de 4 s de espera: abranda, não bloqueia a conta.
      tick(4000);
      expect((await login()).status).toBe(401);
    });

    it('um login certo recomeça a contagem; um erro do servidor não conta', async () => {
      let status = 401;
      const { login, tick } = slowApp(() => status);
      await login();
      await login();
      tick(1000);
      status = 200;
      expect((await login()).status).toBe(200);
      status = 401;
      expect((await login()).status).toBe(401);
      expect((await login()).status).toBe(401);
      status = 500;
      tick(1000);
      expect((await login()).status).toBe(500);
      // A vez reservada foi libertada e o 500 não contou como falha.
      expect((await login()).status).toBe(500);
    });

    it('tentativas em paralelo para o mesmo email: só uma passa em cada vez', async () => {
      const { login, tick } = slowApp(() => 401);
      await login();
      await login();
      tick(1000);
      const results = await Promise.all([login(), login(), login()]);
      expect(results.map((r) => r.status).sort()).toEqual([401, 429, 429]);
    });

    it('a contagem expira ao fim da janela sem falhas', async () => {
      const { login, tick } = slowApp(() => 401);
      await login();
      await login();
      tick(15 * 60 * 1000 + 1);
      expect((await login()).status).toBe(401);
      expect((await login()).status).toBe(401);
    });
  });
});

// /api/health é o health check do Render: tem de ver a base de dados, senão um Neon parado passa por «ok».
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('responde ok depois de um SELECT 1 à base de dados', async () => {
  const query = vi.spyOn(prisma, '$queryRaw');
  const res = await request(app).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: 'ok' });
  expect(query).toHaveBeenCalledTimes(1);
});

it('responde 503 se a base de dados falhar', async () => {
  vi.spyOn(prisma, '$queryRaw').mockImplementation((() =>
    Promise.reject(new Error('ligação recusada'))) as unknown as typeof prisma.$queryRaw);
  const res = await request(app).get('/api/health');
  expect(res.status).toBe(503);
  expect(res.body).toEqual({ status: 'unavailable' });
});

it('responde 503 se a base de dados não responder a tempo', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(prisma, '$queryRaw').mockImplementation((() => new Promise(() => {})) as unknown as typeof prisma.$queryRaw);
  const pending = request(app)
    .get('/api/health')
    .then((r) => r);
  await vi.waitFor(() => expect(prisma.$queryRaw).toHaveBeenCalled());
  await vi.advanceTimersByTimeAsync(5000);
  const res = await pending;
  expect(res.status).toBe(503);
});

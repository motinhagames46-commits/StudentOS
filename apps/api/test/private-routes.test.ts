// Todas as rotas com dados de uma conta exigem sessão (spec §12.2). Percorre os routers montados em app.ts e
// confirma 401 sem cookie em cada método e caminho; falha também se um router novo ficar fora de privateRouters.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { Router } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app, privateRouters } from '../src/app.js';
import { insightsRouter } from '../src/routes/insights.js';

interface RouteLayer {
  route?: { path: unknown; methods: Record<string, boolean> };
}

const isRouter = (value: unknown): value is Router =>
  typeof value === 'function' && Array.isArray((value as { stack?: unknown }).stack);

/** Rotas de um router: método e caminho completo, com os parâmetros trocados por «1». */
function routesOf(mount: string, router: Router): { method: string; url: string }[] {
  return (router.stack as RouteLayer[]).flatMap(({ route }) => {
    if (!route) return [];
    const paths = Array.isArray(route.path) ? route.path : [route.path];
    return paths.flatMap((p) => {
      if (typeof p !== 'string') throw new Error(`Caminho que o teste não sabe percorrer: ${String(p)}`);
      const url = `/api${mount === '/' ? '' : mount}${p === '/' && mount !== '/' ? '' : p}`.replace(/:\w+/g, '1');
      return Object.keys(route.methods).map((method) => ({ method, url }));
    });
  });
}

const privateRoutes = privateRouters.flatMap(([mount, router]) => routesOf(mount, router));

function send(method: string, url: string) {
  const req = request(app)[method as 'get' | 'post' | 'patch' | 'put' | 'delete'](url);
  return method === 'get' ? req : req.send({});
}

describe('rotas privadas', () => {
  it('cada router de src/routes (exceto o de autenticação) está montado atrás do requireAuth', async () => {
    const dir = path.resolve(import.meta.dirname, '../src/routes');
    const routers: [string, Router][] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const module = (await import(path.join(dir, file))) as Record<string, unknown>;
      for (const [name, value] of Object.entries(module)) if (isRouter(value)) routers.push([name, value]);
    }
    const mounted = new Set(privateRouters.map(([, router]) => router));
    const outside = routers.filter(([name, router]) => name !== 'authRouter' && !mounted.has(router));
    expect(outside.map(([name]) => name)).toEqual([]);
    expect(routers.length).toBe(privateRouters.length + 1);
  });

  it.each(privateRoutes)('$method $url sem cookie responde 401', async ({ method, url }) => {
    const res = await send(method, url);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('percorre todas as rotas (nenhum router vazio por engano)', () => {
    expect(privateRoutes.length).toBeGreaterThan(80);
    for (const [mount, router] of privateRouters) expect(routesOf(mount, router).length, mount).toBeGreaterThan(0);
  });

  it('uma rota nova no router de estatísticas (montado na raiz) também exige sessão', async () => {
    insightsRouter.get('/rota-nova-de-teste', (_req, res) => {
      res.json({ fuga: true });
    });
    try {
      expect((await request(app).get('/api/rota-nova-de-teste')).status).toBe(401);
    } finally {
      insightsRouter.stack.pop();
    }
  });

  it('ficam abertas só /api/health e as rotas de entrada', async () => {
    expect((await request(app).get('/api/health')).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({})).status).toBe(400);
    expect((await request(app).post('/api/auth/logout')).status).toBe(204);
  });
});

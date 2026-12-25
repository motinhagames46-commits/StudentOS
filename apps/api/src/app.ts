import { existsSync } from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type RequestHandler, type Router } from 'express';
import helmet from 'helmet';
import { env } from './lib/env.js';
import { prisma } from './lib/prisma.js';
import {
  accountLimiter,
  costlyLimiter,
  credentialLimiter,
  generalLimiter,
  loginLimits,
  registerLimiter,
} from './lib/rate-limit.js';
import { requireAuth } from './middleware/auth.js';
import { apiNotFound, errorHandler, requestId, requireJsonBody } from './middleware/errors.js';
import { aiRouter } from './routes/ai.js';
import { assessmentsRouter } from './routes/assessments.js';
import { assistantRouter } from './routes/assistant.js';
import { authRouter } from './routes/auth.js';
import { dashboardRouter } from './routes/dashboard.js';
import { disciplinesRouter } from './routes/disciplines.js';
import { documentsRouter } from './routes/documents.js';
import { financesRouter } from './routes/finances.js';
import { importsRouter } from './routes/imports.js';
import { insightsRouter } from './routes/insights.js';
import { integrationsRouter } from './routes/integrations.js';
import { meRouter } from './routes/me.js';
import { plannedSessionsRouter } from './routes/planned-sessions.js';
import { plannerRouter, preferencesRouter } from './routes/planner.js';
import { quizzesRouter, reviewsRouter } from './routes/quizzes.js';
import { scheduleBlocksRouter } from './routes/schedule-blocks.js';
import { semestersRouter } from './routes/semesters.js';
import { studySessionsRouter } from './routes/study-sessions.js';
import { tasksRouter } from './routes/tasks.js';
import { transfersRouter } from './routes/transfers.js';

const WEB_DIST = path.resolve(import.meta.dirname, '../../web/dist');

/**
 * Todos os routers com dados de uma conta, montados só atrás do requireAuth (test/private-routes.test.ts percorre
 * cada rota e exige 401 sem cookie, e falha se um router novo de src/routes ficar fora desta lista).
 * O de estatísticas, calendário e alertas fica na raiz e por último: uma rota nova lá dentro também exige sessão
 * (e, por isso, um caminho inexistente sem sessão responde 401 em vez de 404).
 */
export const privateRouters: readonly (readonly [string, Router])[] = [
  ['/me', meRouter],
  ['/transfers', transfersRouter],
  ['/semesters', semestersRouter],
  ['/disciplines', disciplinesRouter],
  ['/assessments', assessmentsRouter],
  ['/tasks', tasksRouter],
  ['/dashboard', dashboardRouter],
  ['/study-sessions', studySessionsRouter],
  ['/imports', importsRouter],
  ['/schedule-blocks', scheduleBlocksRouter],
  ['/preferences', preferencesRouter],
  ['/planner', plannerRouter],
  ['/planned-sessions', plannedSessionsRouter],
  ['/integrations', integrationsRouter],
  ['/ai', aiRouter],
  ['/documents', documentsRouter],
  ['/assistant', assistantRouter],
  ['/quizzes', quizzesRouter],
  ['/reviews', reviewsRouter],
  ['/finances', financesRouter],
  ['/', insightsRouter],
];

/** Envios que passam dos 100 KB: importações (até 2 MB) e documentos (até 15 MB). */
const LARGE_UPLOADS = new Set(['/api/imports', '/api/documents']);

/** Tempo máximo do SELECT 1 do /api/health: um Neon suspenso a acordar demora ~1 s; mais do que isto é falha. */
const HEALTH_DB_TIMEOUT_MS = 5000;

/** A BD responde a um SELECT 1 dentro do tempo limite? */
async function databaseResponds(): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), HEALTH_DB_TIMEOUT_MS);
  });
  try {
    return await Promise.race([prisma.$queryRaw`SELECT 1`.then(() => true), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.isProd) app.set('trust proxy', 1);

  app.use(requestId);
  // Um separador aberto antes de um deploy continua com o código antigo: a versão vai em cada resposta.
  app.use((_req, res, next) => {
    if (env.APP_VERSION) res.setHeader('X-App-Version', env.APP_VERSION);
    next();
  });
  app.use(helmet());
  app.use(cookieParser());

  const api = express.Router();
  api.use(requireJsonBody);

  // Corpo até 100 KB. Nas rotas privadas só é lido depois da sessão e dos limites de pedidos: um pedido anónimo não
  // gasta memória. Os dois envios grandes leem o corpo no próprio router, com o seu limite.
  const smallJson = express.json({ limit: '100kb' });
  const privateJson: RequestHandler = (req, res, next) => {
    const large = req.method === 'POST' && req.path === '/' && LARGE_UPLOADS.has(req.baseUrl);
    if (large) next();
    else smallJson(req, res, next);
  };
  // Na entrada, antes dos limites: o do login conta por email, que vem no corpo.
  api.use('/auth', smallJson);

  // Secção 12.3 — limites de pedidos em camadas (desativados nos outros testes; ver test/rate-limit.test.ts)
  const limits = !env.isTest;
  if (limits) {
    api.use(generalLimiter(env.RATE_LIMIT_PER_15_MIN));
    api.post('/auth/register', registerLimiter(env.RATE_LIMIT_REGISTER_PER_HOUR));
    api.post('/auth/login', ...loginLimits());
    const credentials = credentialLimiter();
    // Inclui os códigos de transferência: só as tentativas falhadas contam (adivinhar códigos).
    api.use(['/auth/login', '/me/password', '/transfers/preview', '/transfers/accept'], credentials);
    api.delete('/me', credentials);
  }
  // Rotas com sessão: limite por conta (não pelo IP partilhado) e um mais apertado nas operações caras.
  const authed = limits ? [requireAuth, accountLimiter()] : [requireAuth];
  if (limits) {
    const costly = costlyLimiter();
    api.post(
      [
        '/planner/preview',
        '/planner/replan',
        '/imports',
        '/transfers',
        '/ai/check',
        '/documents',
        '/documents/:id/read',
        '/assistant/ask',
        '/quizzes',
        '/quizzes/:id/answer',
        '/finances/insights',
      ],
      requireAuth,
      costly,
    );
    api.get(['/me/export', '/me/calendar.ics'], requireAuth, costly);
  }

  // Estado real, com a BD: sem ela (Neon suspenso por quota, ligação perdida) responde 503. O health check do Render
  // é «/» de propósito (render.yaml): reiniciar o servidor não traz a BD de volta e tirava do ar a página de entrada.
  api.get('/health', async (_req, res) => {
    if (await databaseResponds()) {
      res.json({ status: 'ok' });
    } else {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  api.use('/auth', authRouter);
  for (const [mount, router] of privateRouters) api.use(mount, ...authed, privateJson, router);
  api.use(apiNotFound);

  app.use('/api', api);

  // Produção: uma só origem — o Express serve também o frontend (secção 8.1).
  if (existsSync(WEB_DIST)) {
    // Ficheiros com hash no nome nunca mudam: cache longa. Um ficheiro em falta (versão antiga) dá 404, não o HTML.
    app.use(
      '/assets',
      express.static(path.join(WEB_DIST, 'assets'), { immutable: true, maxAge: '1y' }),
      (_req, res) => {
        res.status(404).end();
      },
    );
    app.use(express.static(WEB_DIST, { index: false, maxAge: '1h' }));
    app.get('/{*path}', (_req, res) => {
      // O HTML revalida sempre, para cada publicação chegar logo ao browser.
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(WEB_DIST, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}

export const app = createApp();

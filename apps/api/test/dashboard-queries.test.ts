// O painel pede vários dados à base de dados: as consultas que não dependem umas das outras vão ao mesmo tempo.
// Em série, cada uma somava uma ida e volta ao Neon à espera de quem abre a página.
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { createUserAndLogin, resetDb } from './helpers.js';

let cookie: string[];

beforeEach(async () => {
  await resetDb();
  ({ cookie } = await createUserAndLogin('ana'));
});
afterEach(() => vi.restoreAllMocks());

type Query = (args: unknown) => Promise<unknown>;

/** Prende a consulta `first` até a consulta `other` começar; devolve se `other` começou sem esperar por ela. */
function holdUntilStarted(first: [object, string], other: [object, string]) {
  let started!: () => void;
  const otherStarted = new Promise<true>((resolve) => (started = () => resolve(true)));
  let together: boolean | null = null;
  const spy = ([delegate, method]: [object, string], before: () => Promise<void> | void) => {
    const real = (delegate as Record<string, Query>)[method]!.bind(delegate);
    vi.spyOn(delegate as Record<string, Query>, method).mockImplementation(async (args) => {
      await before();
      return real(args);
    });
  };
  spy(other, started);
  spy(first, async () => {
    const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), 500));
    together = await Promise.race([otherStarted, timeout]);
  });
  return () => together;
}

const semester: [object, string] = [prisma.semester, 'findFirst'];
const preferences: [object, string] = [prisma.studyPreferences, 'createMany'];

it.each([
  [
    '/api/dashboard: disciplinas sem esperar pelo semestre',
    '/api/dashboard',
    semester,
    [prisma.discipline, 'findMany'],
  ],
  ['/api/me: semestre sem esperar pela conta', '/api/me', [prisma.user, 'findUniqueOrThrow'], semester],
  [
    '/api/planner/suggestion: trabalho sem esperar pelas preferências',
    '/api/planner/suggestion',
    preferences,
    [prisma.task, 'findMany'],
  ],
  [
    '/api/planner/suggestion: semestres sem esperar pelas avaliações',
    '/api/planner/suggestion',
    [prisma.assessment, 'findMany'],
    [prisma.semester, 'findMany'],
  ],
  [
    '/api/preferences/study: disponibilidade sem esperar pelas preferências',
    '/api/preferences/study',
    preferences,
    [prisma.availabilityRule, 'findMany'],
  ],
] as [string, string, [object, string], [object, string]][])('%s', async (_name, url, first, other) => {
  const together = holdUntilStarted(first, other);
  const res = await request(app).get(url).set('Cookie', cookie);
  expect(res.status).toBe(200);
  expect(together()).toBe(true);
});

it('o painel mostra só as disciplinas do semestre ativo; sem semestre ativo, mostra todas', async () => {
  const { userId } = await prisma.discipline.findFirstOrThrow({ select: { userId: true } });
  const old = await prisma.semester.create({
    data: {
      userId,
      label: 'Semestre antigo',
      startDate: new Date('2025-09-15T00:00:00Z'),
      endDate: new Date('2026-01-31T00:00:00Z'),
    },
  });
  await prisma.discipline.updateMany({
    where: { userId },
    data: { semesterId: (await prisma.semester.findFirstOrThrow({ where: { userId, isActive: true } })).id },
  });
  await prisma.discipline.create({ data: { userId, name: 'Antiga', code: 'ANT', ects: 6, semesterId: old.id } });

  const codes = async () =>
    (await request(app).get('/api/dashboard').set('Cookie', cookie)).body.disciplines.map(
      (d: { code: string }) => d.code,
    );
  expect(await codes()).toEqual(['PW']);
  await prisma.semester.updateMany({ where: { userId }, data: { isActive: false } });
  expect(await codes()).toEqual(['ANT', 'PW']);
});

// Quantas leituras de documentos correm ao mesmo tempo: cada uma ocupa dezenas de MB, e o Render gratuito tem 512.
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { z } from 'zod';
import { setAiProviderForTests } from '../src/ai/access.js';
import type { AiPart, GenerateOptions } from '../src/ai/provider.js';
import { app } from '../src/app.js';
import { env } from '../src/lib/env.js';
import { prisma } from '../src/lib/prisma.js';
import { FakeAiProvider } from './fake-ai.js';
import { registerUser, resetDb } from './helpers.js';

/** Fornecedor falso que só responde depois de `release()`: as leituras ficam a meio até lá. */
class HeldAi extends FakeAiProvider {
  release!: () => void;
  private readonly released = new Promise<void>((resolve) => (this.release = resolve));

  override async generateJson<T extends z.ZodType>(schema: T, parts: AiPart[], options?: GenerateOptions) {
    const answer = super.generateJson(schema, parts, options);
    await this.released;
    return answer;
  }

  /** Conteúdo dos ficheiros recebidos, pela ordem de chegada (cada leitura faz dois pedidos com o mesmo). */
  get filesRead() {
    return [...new Set(this.requests.map(([part]) => (part as { inlineData: { data: string } }).inlineData.data))];
  }
}

let cookie: string[];
let ai: HeldAi;

beforeEach(async () => {
  await resetDb();
  const owner = await registerUser('dono');
  cookie = owner.cookie;
  env.AI_ALLOWED_USER_IDS = [owner.user.id];
  await request(app).post('/api/ai/consent').set('Cookie', cookie);
  const extraction = { title: 'Lido', pageCount: 1, text: 'Texto.', items: [] };
  ai = new HeldAi(Array.from({ length: 20 }, () => extraction));
  setAiProviderForTests(ai);
});
afterEach(async () => {
  ai.release();
  await settled();
  env.AI_ALLOWED_USER_IDS = [];
  setAiProviderForTests(undefined);
});

/** JPEG diferente por documento, para se saber qual foi lido. */
const photo = (n: number) => Buffer.from([0xff, 0xd8, 0xff, n]).toString('base64');

async function upload(n: number): Promise<number> {
  const res = await request(app)
    .post('/api/documents')
    .set('Cookie', cookie)
    .send({ files: [{ filename: `${n}.jpg`, mimeType: 'image/jpeg', data: photo(n) }] });
  expect(res.status).toBe(202);
  return res.body.id as number;
}

const list = async () =>
  (await request(app).get('/api/documents').set('Cookie', cookie)).body as { id: number; status: string }[];
const statusOf = async (id: number) => (await list()).find((d) => d.id === id)?.status;

/** Espera que nada esteja a ser lido e devolve a lista. */
async function settled() {
  for (let i = 0; i < 200; i++) {
    const docs = await list();
    if (docs.every((d) => d.status !== 'PROCESSING')) return docs;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('As leituras não terminaram');
}

it('uma leitura de cada vez; as outras esperam pela vez, por ordem, e acabam todas', async () => {
  for (const n of [1, 2, 3]) await upload(n);
  await new Promise((r) => setTimeout(r, 200));
  expect(ai.filesRead).toEqual([photo(1)]);

  ai.release();
  expect((await settled()).map((d) => d.status)).toEqual(['READY', 'READY', 'READY']);
  // As que esperaram leram o ficheiro guardado, igual ao que foi enviado.
  expect(ai.filesRead).toEqual([1, 2, 3].map(photo));
});

it('um documento à espera da vez não passa por interrompido, por muito que espere', async () => {
  await upload(1);
  const second = await upload(2);
  await prisma.$executeRaw`UPDATE "StudyDocument" SET "updatedAt" = now() - interval '20 minutes' WHERE id = ${second}`;
  expect(await statusOf(second)).toBe('PROCESSING');

  ai.release();
  await settled();
  expect(await statusOf(second)).toBe('READY');
});

it('um documento apagado enquanto espera não chega a ser enviado à IA', async () => {
  await upload(1);
  const second = await upload(2);
  await upload(3);
  await request(app).delete(`/api/documents/${second}`).set('Cookie', cookie).expect(204);
  ai.release();
  expect(await settled()).toHaveLength(2);
  expect(ai.filesRead).toEqual([1, 3].map(photo));
});

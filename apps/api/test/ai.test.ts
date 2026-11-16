import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { setAiProviderForTests } from '../src/ai/access.js';
import { GeminiProvider } from '../src/ai/gemini.js';
import { AiError, EMBEDDING_DIMENSIONS } from '../src/ai/provider.js';
import { app } from '../src/app.js';
import { cleanSecret, env } from '../src/lib/env.js';
import { prisma } from '../src/lib/prisma.js';
import { FakeAiProvider } from './fake-ai.js';
import { PASSWORD, createUserAndLogin, resetDb, userIdOf } from './helpers.js';

let owner: string[];
let other: string[];

beforeEach(async () => {
  await resetDb();
  ({ cookie: owner } = await createUserAndLogin('dono'));
  ({ cookie: other } = await createUserAndLogin('colega'));
  env.AI_ALLOWED_USER_IDS = [await userIdOf('dono')];
  setAiProviderForTests(new FakeAiProvider([{ ok: true }]));
});

afterEach(() => {
  env.AI_ALLOWED_USER_IDS = [];
  setAiProviderForTests(undefined);
});

const status = (cookie: string[]) => request(app).get('/api/ai/status').set('Cookie', cookie);

describe('acesso à IA: lista de contas, chave e consentimento', () => {
  it('uma conta fora da lista só vê NOT_ALLOWED e não pode dar consentimento', async () => {
    expect((await status(other)).body).toEqual({ status: 'NOT_ALLOWED' });
    const consent = await request(app).post('/api/ai/consent').set('Cookie', other);
    expect(consent.status).toBe(403);
    expect(consent.body.error.code).toBe('AI_NOT_ALLOWED');
  });

  it('o acesso é pelo id da conta: outra conta registada com o mesmo email não herda a IA', async () => {
    expect((await status(owner)).body.status).toBe('NEEDS_CONSENT');
    // O email nunca é verificado: se a conta autorizada desaparecer, quem registar o mesmo email não ganha a IA.
    await prisma.user.delete({ where: { email: 'dono@exemplo.pt' } });
    const { cookie: impostor } = await createUserAndLogin('dono');
    expect((await status(impostor)).body).toEqual({ status: 'NOT_ALLOWED' });
    expect((await request(app).post('/api/ai/consent').set('Cookie', impostor)).status).toBe(403);
  });

  it('sem chave no servidor fica NOT_CONFIGURED', async () => {
    setAiProviderForTests(null);
    expect((await status(owner)).body.status).toBe('NOT_CONFIGURED');
  });

  it('o consentimento ativa e retirá-lo desativa; fica registada a versão e a data', async () => {
    expect((await status(owner)).body).toMatchObject({ status: 'NEEDS_CONSENT', model: 'fake' });
    const given = await request(app).post('/api/ai/consent').set('Cookie', owner);
    expect(given.body).toMatchObject({ status: 'ENABLED', consentVersion: '2026-10-29.2' });
    expect(given.body.consentAt).toEqual(expect.any(String));

    expect((await request(app).delete('/api/ai/consent').set('Cookie', owner)).status).toBe(204);
    expect((await status(owner)).body).toMatchObject({ status: 'NEEDS_CONSENT', consentAt: null });
  });

  it('um consentimento dado a um texto anterior deixa de valer: volta a NEEDS_CONSENT', async () => {
    await request(app).post('/api/ai/consent').set('Cookie', owner);
    await prisma.user.update({ where: { email: 'dono@exemplo.pt' }, data: { aiConsentVersion: '2026-10-26' } });
    expect((await status(owner)).body).toMatchObject({ status: 'NEEDS_CONSENT', consentVersion: '2026-10-26' });
    expect((await request(app).post('/api/ai/check').set('Cookie', owner)).status).toBe(403);
  });

  it('a verificação só corre com a IA ativa e só diz «ligado» com uma resposta válida', async () => {
    const check = () => request(app).post('/api/ai/check').set('Cookie', owner);
    const blocked = await check();
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('AI_NOT_ENABLED');

    await request(app).post('/api/ai/consent').set('Cookie', owner);
    expect((await check()).body).toEqual({ ok: true, model: 'fake' });
    // A fila do fornecedor falso esvaziou: resposta inválida → 502 em português, sem detalhes técnicos
    const invalid = await check();
    expect(invalid.status).toBe(502);
    expect(invalid.body.error).toMatchObject({ code: 'AI_INVALID_RESPONSE' });
  });
});

describe('Gemini pela API REST', () => {
  const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  const answer = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });

  it('envia a chave só no cabeçalho e o esquema Zod como JSON Schema; valida a resposta', async () => {
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => ok(answer('{"nota": 14}')));
    const gemini = new GeminiProvider('chave-secreta', 'modelo-x', 'emb-y', fetchMock as unknown as typeof fetch);
    const result = await gemini.generateJson(z.object({ nota: z.number() }), [{ text: 'olá' }]);
    expect(result).toEqual({ nota: 14 });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/modelo-x:generateContent');
    expect(url).not.toContain('chave-secreta');
    expect(init?.headers).toMatchObject({ 'x-goog-api-key': 'chave-secreta' });
    const body = JSON.parse(String(init?.body)) as { generationConfig: Record<string, unknown> };
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'high' });
    expect(body.generationConfig.responseJsonSchema).toMatchObject({
      type: 'object',
      properties: { nota: { type: 'number' } },
    });
    expect(body.generationConfig.responseJsonSchema).not.toHaveProperty('$schema');

    await gemini.generateJson(z.object({ nota: z.number() }), [{ text: 'olá' }], { thinking: 'low' });
    const low = JSON.parse(String(fetchMock.mock.calls[1]![1]?.body)) as { generationConfig: Record<string, unknown> };
    expect(low.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });

  it('apaga uma cópia da Files API com DELETE; já apagada (404) não é erro; nunca manda a chave para outro endereço', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(new Response('{}', { status: 500 }));
    const gemini = new GeminiProvider('chave-secreta', 'modelo-x', 'emb-y', fetchMock as unknown as typeof fetch);
    const uri = 'https://generativelanguage.googleapis.com/v1beta/files/abc-123';
    await gemini.deleteFile(uri);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(uri);
    expect(init).toMatchObject({ method: 'DELETE', headers: { 'x-goog-api-key': 'chave-secreta' } });

    await expect(gemini.deleteFile(uri)).resolves.toBeUndefined();
    await expect(gemini.deleteFile(uri)).rejects.toBeInstanceOf(AiError);

    await expect(gemini.deleteFile('https://exemplo.pt/v1beta/files/abc')).rejects.toBeInstanceOf(AiError);
    await expect(
      gemini.deleteFile('https://generativelanguage.googleapis.com/v1beta/files/abc/../../models'),
    ).rejects.toBeInstanceOf(AiError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('regista uma linha por chamada (tarefa, modelo, raciocínio, envio, tokens, tempo); nunca a chave nem o texto', async () => {
    const usageMetadata = { promptTokenCount: 1200, thoughtsTokenCount: 300, candidatesTokenCount: 8 };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...answer('{"nota": 14}'), usageMetadata })))
      .mockResolvedValueOnce(new Response('{}', { status: 429 }));
    const gemini = new GeminiProvider('chave-secreta', 'modelo-x', 'emb-y', fetchMock as unknown as typeof fetch);
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    env.isTest = false;
    let lines: string[];
    try {
      const parts = [{ text: 'apontamentos privados do estudante' }];
      await gemini.generateJson(z.object({ nota: z.number() }), parts, { task: 'quiz', thinking: 'low' });
      await expect(gemini.generateJson(z.object({ nota: z.number() }), parts)).rejects.toBeInstanceOf(AiError);
      lines = info.mock.calls.map((c) => String(c[0]));
    } finally {
      env.isTest = true;
      info.mockRestore();
    }
    expect(lines[0]).toMatch(
      /^\[ia\] quiz modelo=modelo-x raciocínio=low envio=0\.0MB ficheiros=0 tokens=entrada:1200,cache:0,pensamento:300,saída:8 ms=\d+ estado=ok$/,
    );
    expect(lines[1]).toMatch(/^\[ia\] pedido modelo=modelo-x raciocínio=high .* estado=AI_RATE_LIMITED$/);
    expect(lines.join('\n')).not.toMatch(/chave-secreta|privados/);
  });

  it('respostas fora do esquema, vazias ou com limite de pedidos dão erros claros', async () => {
    const schema = z.object({ nota: z.number() });
    const withResponse = (response: Promise<Response>) =>
      new GeminiProvider('k', 'm', 'e', (() => response) as unknown as typeof fetch);
    await expect(withResponse(ok(answer('{"nota": "catorze"}'))).generateJson(schema, [])).rejects.toMatchObject({
      code: 'AI_INVALID_RESPONSE',
    });
    await expect(withResponse(ok({ candidates: [] })).generateJson(schema, [])).rejects.toMatchObject({
      code: 'AI_BLOCKED',
    });
    const cut = { candidates: [{ content: { parts: [{ text: '{"nota": 1' }] }, finishReason: 'MAX_TOKENS' }] };
    await expect(withResponse(ok(cut)).generateJson(schema, [])).rejects.toThrow(/demasiado longa/);
    await expect(
      withResponse(Promise.resolve(new Response('{}', { status: 429 }))).generateJson(schema, []),
    ).rejects.toBeInstanceOf(AiError);
  });

  it('sem resposta, diz porquê: chave com formato inválido ou demora; a chave nunca vai para o detalhe', async () => {
    const failing = (error: Error) =>
      new GeminiProvider('k', 'm', 'e', (() => Promise.reject(error)) as unknown as typeof fetch);
    const schema = z.object({ ok: z.boolean() });
    const invalid = failing(new TypeError('Headers.append: "CHAVE\nSECRETA" is an invalid header value.'));
    await expect(invalid.generateJson(schema, [])).rejects.toMatchObject({
      message: expect.stringMatching(/formato inválido/),
      detail: 'Gemini sem resposta: TypeError', // sem a mensagem original, que traz a chave
    });
    await expect(
      failing(Object.assign(new Error('timeout'), { name: 'TimeoutError' })).generateJson(schema, []),
    ).rejects.toThrow(/demorou demasiado/);
  });

  it('a chave lida do ambiente perde espaços, quebras de linha e aspas', () => {
    expect(cleanSecret(' "AIza-abc\ndef_123" \n')).toBe('AIza-abcdef_123');
    expect(cleanSecret(undefined)).toBe('');
  });

  it('pede vetores de 768 dimensões por tipo de tarefa e devolve-os normalizados', async () => {
    const raw = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 2);
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) => ok({ embeddings: [{ values: raw }] }));
    const gemini = new GeminiProvider('k', 'm', 'gemini-embedding-001', fetchMock as unknown as typeof fetch);
    const [vector] = await gemini.embed(['texto'], 'query');
    expect(Math.hypot(...vector!)).toBeCloseTo(1, 6);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain('gemini-embedding-001:batchEmbedContents');
    expect(JSON.parse(String(init?.body)).requests[0]).toMatchObject({
      taskType: 'RETRIEVAL_QUERY',
      outputDimensionality: 768,
    });

    const wrong = new GeminiProvider('k', 'm', 'e', (() =>
      ok({ embeddings: [{ values: [1, 2] }] })) as unknown as typeof fetch);
    await expect(wrong.embed(['texto'], 'document')).rejects.toMatchObject({ code: 'AI_INVALID_RESPONSE' });
  });
});

describe('Files API do Gemini', () => {
  const ROOT = 'https://generativelanguage.googleapis.com';
  const file = (state: string) => ({
    name: 'files/abc',
    uri: `${ROOT}/v1beta/files/abc`,
    state,
    expirationTime: '2026-10-31T10:00:00Z',
  });

  it('envio retomável: início com os metadados, conteúdo para o URL devolvido e espera até ACTIVE', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const calls: { url: string; init?: RequestInit }[] = [];
    const replies = [
      new Response('{}', { status: 200, headers: { 'x-goog-upload-url': `${ROOT}/upload/v1beta/files?upload_id=1` } }),
      new Response(JSON.stringify({ file: file('PROCESSING') }), { status: 200 }),
      new Response(JSON.stringify(file('ACTIVE')), { status: 200 }),
    ];
    const fetchMock = (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(replies.shift()!);
    };
    const gemini = new GeminiProvider('chave', 'm', 'e', fetchMock as unknown as typeof fetch);
    const pending = gemini.uploadFile(new Uint8Array([1, 2, 3]), 'application/pdf', 'BD.pdf');
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ uri: `${ROOT}/v1beta/files/abc`, expiresAt: new Date('2026-10-31T10:00:00Z') });
    vi.useRealTimers();

    expect(calls[0]!.url).toBe(`${ROOT}/upload/v1beta/files`);
    expect(calls[0]!.init?.headers).toMatchObject({
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': '3',
      'X-Goog-Upload-Header-Content-Type': 'application/pdf',
      'x-goog-api-key': 'chave',
    });
    expect(calls[1]!.url).toBe(`${ROOT}/upload/v1beta/files?upload_id=1`);
    expect(calls[1]!.init?.headers).toMatchObject({ 'X-Goog-Upload-Command': 'upload, finalize' });
    expect(calls[2]!.url).toBe(`${ROOT}/v1beta/files/abc`);
  });

  it('recusa um URL de envio fora da Google e uma chave diferente tem outro âmbito', async () => {
    const elsewhere = new GeminiProvider('chave', 'm', 'e', (() =>
      Promise.resolve(
        new Response('{}', { status: 200, headers: { 'x-goog-upload-url': 'https://evil.example/upload' } }),
      )) as unknown as typeof fetch);
    await expect(elsewhere.uploadFile(new Uint8Array([1]), 'image/png', 'a.png')).rejects.toMatchObject({
      code: 'AI_INVALID_RESPONSE',
    });
    expect(new GeminiProvider('outra', 'm', 'e').fileScope).not.toBe(elsewhere.fileScope);
    expect(elsewhere.fileScope).not.toContain('chave');
  });
});

describe('dados novos na exportação e na eliminação da conta', () => {
  async function seedOwnerData() {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'dono@exemplo.pt' } });
    const doc = await prisma.studyDocument.create({
      data: { title: 'Apontamentos BD', source: 'TEXT', text: 'Normalização', userId: user.id },
    });
    await prisma.documentChunk.create({
      data: {
        documentId: doc.id,
        userId: user.id,
        ordinal: 0,
        content: 'Normalização',
        embedding: [1, 0],
        embeddingModel: 'm',
      },
    });
    await prisma.documentFile.create({
      data: {
        documentId: doc.id,
        userId: user.id,
        ordinal: 0,
        filename: 'a.jpg',
        mimeType: 'image/jpeg',
        size: 3,
        data: new Uint8Array([255, 216, 255]),
      },
    });
    await prisma.studyCard.create({ data: { kind: 'SHORT', question: 'O que é a 3FN?', userId: user.id } });
    await prisma.financeTransaction.create({
      data: { kind: 'EXPENSE', amountCents: 450, occurredOn: new Date('2026-10-20'), userId: user.id },
    });
    return user;
  }

  it('a exportação inclui documentos, perguntas e finanças, sem os vetores', async () => {
    await seedOwnerData();
    const { body } = await request(app).get('/api/me/export').set('Cookie', owner);
    expect(body.studyDocuments).toHaveLength(1);
    expect(body.documentChunks[0]).toEqual({
      id: expect.any(Number),
      documentId: expect.any(Number),
      ordinal: 0,
      content: 'Normalização',
    });
    expect(body.studyCards).toHaveLength(1);
    // Do ficheiro original seguem só os dados (nome, tipo, tamanho), não o conteúdo.
    expect(body.documentFiles).toEqual([
      {
        id: expect.any(Number),
        documentId: expect.any(Number),
        ordinal: 0,
        filename: 'a.jpg',
        mimeType: 'image/jpeg',
        size: 3,
      },
    ]);
    expect(body.transactions[0]).toMatchObject({ amountCents: 450, kind: 'EXPENSE' });
  });

  it('eliminar a conta apaga também os dados novos', async () => {
    const user = await seedOwnerData();
    const res = await request(app)
      .delete('/api/me')
      .set('Cookie', owner)
      .send({ confirmEmail: 'dono@exemplo.pt', password: PASSWORD });
    expect(res.status).toBe(204);
    const where = { where: { userId: user.id } };
    expect(await prisma.studyDocument.count(where)).toBe(0);
    expect(await prisma.documentChunk.count(where)).toBe(0);
    expect(await prisma.documentFile.count(where)).toBe(0);
    expect(await prisma.studyCard.count(where)).toBe(0);
    expect(await prisma.financeTransaction.count(where)).toBe(0);
  });

  it('eliminar a conta apaga também as cópias ainda válidas na Files API', async () => {
    const user = await seedOwnerData();
    const fake = new FakeAiProvider();
    setAiProviderForTests(fake);
    await prisma.documentFile.updateMany({
      where: { userId: user.id },
      data: {
        geminiUri: 'fake://files/da-conta',
        geminiExpiresAt: new Date(Date.now() + 3600_000),
        geminiScope: 'fake',
      },
    });
    const res = await request(app)
      .delete('/api/me')
      .set('Cookie', owner)
      .send({ confirmEmail: 'dono@exemplo.pt', password: PASSWORD });
    expect(res.status).toBe(204);
    expect(fake.deleted).toEqual(['fake://files/da-conta']);
  });
});

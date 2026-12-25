// Leitura dos documentos em segundo plano, depois de responder ao pedido: quantas correm ao mesmo tempo, a fila das
// que esperam e o que acontece às que ficam a meio.
import { DEFAULT_TIMEZONE, zonedDayKey } from '@studentos/shared';
import { HttpError } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { logServerError } from '../middleware/errors.js';
import { aiProvider } from './access.js';
import { chunkText, embedChunks, extractDocument } from './documents.js';
import { AiError } from './provider.js';

/** Uma leitura parada há mais do que isto foi interrompida (o servidor reiniciou ou adormeceu a meio). */
const STALE_PROCESSING_MS = 15 * 60 * 1000;

const INTERRUPTED = 'A leitura foi interrompida (a app foi atualizada ou reiniciada). Carrega em «Tentar de novo».';

/** Limpeza preguiçosa (o plano gratuito não tem tarefas agendadas), como nas importações. */
export async function failStaleReadings(userId: number) {
  await prisma.studyDocument.updateMany({
    where: {
      userId,
      status: 'PROCESSING',
      updatedAt: { lt: new Date(Date.now() - STALE_PROCESSING_MS) },
      // À espera de vez não é estar parado: a fila anda sozinha.
      id: { notIn: waiting.map((r) => r.id) },
    },
    data: { status: 'FAILED', failureReason: INTERRUPTED },
  });
}

/**
 * No arranque do servidor: as leituras correm em memória, por isso as que estavam a meio morreram com o processo
 * anterior (um deploy, por exemplo). Ficam logo FAILED, em vez de esperarem 15 min. Se o processo antigo ainda as
 * acabar durante a troca, o resultado dele (READY) prevalece.
 */
export function failInterruptedReadings() {
  return prisma.studyDocument.updateMany({
    where: { status: 'PROCESSING' },
    data: { status: 'FAILED', failureReason: INTERRUPTED },
  });
}

/**
 * Leituras ao mesmo tempo, de todas as contas. O Render gratuito tem 512 MB e a API parada já ocupa ~220 MB; cada
 * leitura de um documento de 10 MB junta-lhe ~70 MB, durante minutos. Sem limite, oito esgotavam a memória do Node e
 * a app caía (medido localmente a 2026-12-25). Com mais memória, sobe-se este número.
 */
const MAX_READINGS = 1;

interface Reading {
  id: number;
  userId: number;
}
/** Conteúdo em base64, como veio no pedido. */
type UploadFile = { mimeType: string; data: string };

let running = 0;
/** À espera de vez, por ordem de chegada: só os ids, para o conteúdo não ficar em memória. */
const waiting: Reading[] = [];

/**
 * Começa a ler o documento em segundo plano ou, com o máximo a decorrer, põe-no na fila. `files` evita ir buscar à
 * base de dados o que acabou de chegar; quem espera larga-os e lê o ficheiro guardado quando chegar a vez.
 */
export function startReading(reading: Reading, files?: UploadFile[]) {
  if (running >= MAX_READINGS) {
    waiting.push(reading);
    return;
  }
  running++;
  void readDocument(reading, files).finally(() => {
    running--;
    const next = waiting.shift();
    if (next) startReading(next);
  });
}

/** Ficheiros guardados de um documento que ainda está por ler; null se entretanto foi apagado. */
async function storedFiles({ id, userId }: Reading): Promise<UploadFile[] | null> {
  // Marca a hora a que a leitura começa de facto: é dela que contam os 15 min de `failStaleReadings`.
  const { count } = await prisma.studyDocument.updateMany({
    where: { id, userId, status: 'PROCESSING' },
    data: { status: 'PROCESSING' },
  });
  if (count === 0) return null;
  const files = await prisma.documentFile.findMany({
    where: { documentId: id, userId },
    orderBy: { ordinal: 'asc' },
    select: { mimeType: true, data: true },
  });
  return files.map((f) => ({ mimeType: f.mimeType, data: Buffer.from(f.data).toString('base64') }));
}

/**
 * Lê o documento com a IA e grava o resultado. Corre depois de responder ao pedido: com raciocínio alto, a
 * leitura leva minutos. Nunca lança: uma falha fica no documento (FAILED e o motivo) para o estudante ver.
 */
async function readDocument(reading: Reading, received?: UploadFile[]) {
  const { id, userId } = reading;
  try {
    const files = received ?? (await storedFiles(reading));
    if (!files) return;
    const ai = aiProvider();
    if (!ai) throw new AiError('AI_UNAVAILABLE', 'A IA deixou de estar configurada no servidor.');
    const parts = files.map((f) => ({ inlineData: { mimeType: f.mimeType, data: f.data } }));
    const extracted = await extractDocument(ai, parts, zonedDayKey(new Date(), DEFAULT_TIMEZONE));
    if (!extracted.text) {
      throw new HttpError(
        422,
        'DOCUMENT_EMPTY',
        'Não foi possível ler texto neste documento. Tenta uma fotografia mais nítida.',
      );
    }
    const chunks = chunkText(extracted.text);
    const vectors = await embedChunks(ai, chunks);
    // Se o documento foi apagado entretanto, a transação falha e não fica nada para trás.
    await prisma.$transaction([
      prisma.documentChunk.createMany({
        data: chunks.map((content, ordinal) => ({
          documentId: id,
          ordinal,
          content,
          embedding: vectors[ordinal]!,
          embeddingModel: ai.embeddingModel,
          userId,
        })),
      }),
      prisma.studyDocument.update({
        where: { id },
        data: {
          status: 'READY',
          title: extracted.title || undefined,
          pageCount: extracted.pageCount || files.length,
          text: extracted.text,
          proposals: extracted.proposals as object[],
        },
      }),
    ]);
  } catch (err) {
    const known = err instanceof AiError || err instanceof HttpError;
    // Da IA fica só o detalhe seguro; um documento sem texto não é erro do servidor.
    if (!(err instanceof HttpError)) logServerError(`Leitura do documento ${id}`, err);
    await prisma.studyDocument
      .updateMany({
        where: { id, status: 'PROCESSING' },
        data: {
          status: 'FAILED',
          failureReason: known ? err.message : 'Ocorreu um erro inesperado ao ler o documento. Tenta outra vez.',
        },
      })
      .catch((e: unknown) => logServerError(`Leitura do documento ${id}`, e));
  }
}

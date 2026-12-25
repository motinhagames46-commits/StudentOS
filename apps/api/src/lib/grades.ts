import { computeGrades, requiredScore, weightSum, DEFAULT_PASSING_GRADE } from '@studentos/shared';
import type { Prisma } from '../generated/prisma/client.js';

interface DisciplineWithAssessments {
  passingGrade: number;
  assessments: { weight: number; score: number | null; minScore: number | null }[];
}

/** Resumo de notas de uma disciplina, incluído nas respostas da API. */
export function gradeSummary(discipline: DisciplineWithAssessments, target?: number) {
  const summary = computeGrades(discipline.assessments, discipline.passingGrade);
  const passTarget = discipline.passingGrade ?? DEFAULT_PASSING_GRADE;
  return {
    ...summary,
    required: {
      target: target ?? passTarget,
      result: requiredScore(discipline.assessments, target ?? passTarget),
    },
  };
}

/**
 * Soma dos pesos já gravados (sem `exceptId`, a avaliação a editar). Tranca a disciplina até ao fim da transação:
 * dois pedidos em simultâneo não somam pesos lidos antes de o outro gravar, e os 100 % (RN03) mantêm-se.
 */
export async function lockedWeightSum(tx: Prisma.TransactionClient, disciplineId: number, exceptId?: number) {
  await tx.$queryRaw`SELECT id FROM "Discipline" WHERE id = ${disciplineId} FOR UPDATE`;
  const saved = await tx.assessment.findMany({
    where: { disciplineId, id: { not: exceptId } },
    select: { weight: true },
  });
  return weightSum(saved.map((a) => ({ weight: a.weight, score: null })));
}

// Exportação CSV de tarefas e avaliações (RF18), para abrir no Excel ou no Google Sheets em português:
// «;» entre colunas, vírgula decimal, datas de Lisboa (aaaa-mm-dd hh:mm) e BOM, para os acentos saírem certos.
import { assessmentTypeLabels, isoToZonedInput, priorityLabels } from './format';
import type { Discipline, Task } from './types';

type Cell = string | number | null;

function cell(value: Cell): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value).replace('.', ',');
  // Um título que comece por = + - @ seria uma fórmula ao abrir na folha de cálculo.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const toCsv = (rows: Cell[][]) => `\uFEFF${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;

const dateTime = (iso: string | null) => isoToZonedInput(iso).replace('T', ' ');

export const tasksCsv = (tasks: Task[]) =>
  toCsv([
    ['Título', 'Descrição', 'Disciplina', 'Estado', 'Prioridade', 'Prazo', 'Duração estimada (min)', 'Concluída em'],
    ...tasks.map((t) => [
      t.title,
      t.description,
      t.discipline?.name ?? null,
      t.status === 'DONE' ? 'Concluída' : 'Por fazer',
      priorityLabels[t.priority],
      dateTime(t.dueDate),
      t.estimatedMinutes,
      dateTime(t.completedAt),
    ]),
  ]);

export const assessmentsCsv = (disciplines: Discipline[]) =>
  toCsv([
    ['Disciplina', 'Sigla', 'Avaliação', 'Tipo', 'Data', 'Peso (%)', 'Nota', 'Nota mínima'],
    ...disciplines.flatMap((d) =>
      d.assessments.map((a) => [
        d.name,
        d.code,
        a.name,
        assessmentTypeLabels[a.type],
        dateTime(a.date),
        a.weight,
        a.score,
        a.minScore,
      ]),
    ),
  ]);

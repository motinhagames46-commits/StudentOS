import { expect, it } from 'vitest';
import { assessmentsCsv, tasksCsv } from './csv';
import type { Discipline, Task } from './types';

const task = {
  title: 'Relatório',
  description: null,
  discipline: { name: 'Programação Web' },
  status: 'TODO',
  priority: 'HIGH',
  dueDate: '2026-07-01T22:59:00.000Z',
  estimatedMinutes: 90,
  completedAt: null,
} as Task;

it('tarefas: BOM, «;», hora de Lisboa e textos com separadores entre aspas', () => {
  const csv = tasksCsv([{ ...task, description: 'Ler «A»; "B"\ne C' }]);
  expect(csv.startsWith('\uFEFFTítulo;Descrição;')).toBe(true);
  expect(csv).toContain('\r\nRelatório;"Ler «A»; ""B""\ne C";Programação Web;Por fazer;Alta;2026-07-01 23:59;90;\r\n');
});

it('um título que parece uma fórmula sai como texto', () => {
  for (const title of ['=1+1', '+351', '-2', '@SOMA(A1)']) {
    expect(tasksCsv([{ ...task, title }])).toContain(`\r\n'${title};`);
  }
});

it('avaliações: uma linha por avaliação, com vírgula decimal e campos vazios quando não há nota', () => {
  const base = { type: 'EXAM', date: null, minScore: 8, weight: 37.5 };
  const discipline = {
    name: 'Bases de Dados',
    code: 'BD',
    assessments: [
      { ...base, name: 'Exame', score: 13.5 },
      { ...base, name: 'Recurso', score: null },
    ],
  } as Discipline;
  expect(assessmentsCsv([discipline]).split('\r\n').slice(1)).toEqual([
    'Bases de Dados;BD;Exame;Exame;;37,5;13,5;8',
    'Bases de Dados;BD;Recurso;Exame;;37,5;;8',
    '',
  ]);
});

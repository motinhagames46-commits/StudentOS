import {
  DEFAULT_TIMEZONE,
  calendarDaysUntil,
  instantToZoned,
  zonedDayKey,
  zonedToInstant,
  type AssessmentType,
  type BlockKind,
  type GradeStatus,
  type TaskPriority,
} from '@studentos/shared';

const TZ = 'Europe/Lisbon';

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ }).format(
    new Date(iso),
  );
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TZ,
  }).format(new Date(iso));
}

/** Nota em formato português: 13,5 · 8,0 · 9,25 · "—" quando não há valor. */
export function formatGrade(value: number | null | undefined, minDigits = 0): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString('pt-PT', { minimumFractionDigits: minDigits, maximumFractionDigits: 2 });
}

/**
 * "Hoje", "Amanhã", "Daqui a 3 dias", "Ontem", "Há 2 dias" — dias civis em Europe/Lisbon,
 * a mesma regra que o planeador usa nas explicações (calendarDaysUntil).
 */
export function relativeDay(iso: string, now: Date = new Date()): string {
  const days = calendarDaysUntil(new Date(iso), now, DEFAULT_TIMEZONE);
  if (days === 0) return 'Hoje';
  if (days === 1) return 'Amanhã';
  if (days === -1) return 'Ontem';
  return days > 0 ? `Daqui a ${days} dias` : `Há ${-days} dias`;
}

/** Título de uma sessão de estudo: deixa claro que é tempo para estudar, não o evento em si. */
export function studyTitle(title: string | null | undefined, disciplineCode?: string | null): string {
  return ['Estudar', disciplineCode, title].filter(Boolean).join(' · ');
}

/**
 * Converte o valor de um <input type="date"> (aaaa-mm-dd) com a hora de Lisboa para ISO 8601 UTC. Não usa o fuso do
 * browser: nos Açores ou em Erasmus, «20/11 23:59» continua a ser o dia 20 em Lisboa, não o 21.
 */
export function dateInputToIso(value: string, time = '23:59'): string {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  return zonedToInstant(y, m, d, hour, minute, DEFAULT_TIMEZONE).toISOString();
}

/** Dia (aaaa-mm-dd) de um instante no calendário de Lisboa, para um <input type="date">. */
export function isoToDateInput(iso: string | null): string {
  return iso ? zonedDayKey(new Date(iso), DEFAULT_TIMEZONE) : '';
}

export const priorityLabels: Record<TaskPriority, string> = { LOW: 'Baixa', MEDIUM: 'Média', HIGH: 'Alta' };

/** Dias da semana a começar na segunda (spec §3.1), abreviados e por extenso. */
export const WEEKDAY_LABELS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
export const WEEKDAY_NAMES = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

export const assessmentTypeLabels: Record<AssessmentType, string> = {
  TEST: 'Teste',
  EXAM: 'Exame',
  PROJECT: 'Projeto',
  ASSIGNMENT: 'Trabalho',
  PRESENTATION: 'Apresentação',
  OTHER: 'Outro',
};

export const gradeStatusLabels: Record<GradeStatus, string> = {
  'no-assessments': 'Sem avaliações',
  'incomplete-config': 'Pesos incompletos',
  'in-progress': 'Em curso',
  approved: 'Aprovado',
  failed: 'Reprovado',
};

export const disciplineColors = [
  '#2563EB',
  '#16A34A',
  '#9333EA',
  '#EA580C',
  '#0891B2',
  '#DB2777',
  '#A16207',
  '#4F46E5',
];

/** Duração legível: "0 min", "45 s", "12 min", "1 h 05 min". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return '0 min';
  const totalMinutes = Math.floor(ms / 60000);
  if (totalMinutes < 1) return `${Math.floor(ms / 1000)} s`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours} h ${String(minutes).padStart(2, '0')} min` : `${minutes} min`;
}

/** Cronómetro: "05:09" ou "1:05:09". */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Datas de semestre (sem hora): o valor do <input type="date"> vai como meia-noite UTC. */
export const dateOnlyToIso = (value: string) => `${value}T00:00:00.000Z`;
export const isoToDateOnly = (iso: string) => iso.slice(0, 10);

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Valor para <input type="datetime-local"> na hora de Lisboa (independente do fuso do browser). */
export function isoToZonedInput(iso: string | null): string {
  if (!iso) return '';
  const p = instantToZoned(new Date(iso), DEFAULT_TIMEZONE);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Converte o valor de <input type="datetime-local"> (hora de Lisboa) para ISO UTC. */
export function zonedInputToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  return zonedToInstant(+m[1]!, +m[2]!, +m[3]!, +m[4]!, +m[5]!, DEFAULT_TIMEZONE).toISOString();
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: DEFAULT_TIMEZONE }).format(
    new Date(iso),
  );
}

export const blockKindLabels: Record<BlockKind, string> = { CLASS: 'Aula', EVENT: 'Evento', OTHER: 'Compromisso' };

export const originLabels: Record<'MANUAL' | 'IMPORT_ICS' | 'IMPORT_CSV', string> = {
  MANUAL: 'Criado manualmente',
  IMPORT_ICS: 'Importado de .ics',
  IMPORT_CSV: 'Importado de CSV',
};

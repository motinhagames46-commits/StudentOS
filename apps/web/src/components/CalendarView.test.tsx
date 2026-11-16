import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInAzores } from '../lib/azores';
import type { CalendarData, Task } from '../lib/types';
import { CalendarView } from './CalendarView';

const useCalendar = vi.fn();
vi.mock('../hooks/queries', () => ({
  useCalendar: (from: string, to: string) => useCalendar(from, to) as unknown,
  useUpdateTask: () => ({ mutate: vi.fn() }),
}));

const task = (id: number, title: string, dueDate: string): Task => ({
  id,
  title,
  description: null,
  dueDate,
  priority: 'MEDIUM',
  status: 'TODO',
  completedAt: null,
  disciplineId: null,
  discipline: null,
  estimatedMinutes: null,
});

describe('grelha do mês no fuso de Lisboa, com o browser nos Açores', () => {
  runInAzores();

  beforeEach(() => {
    // 23:30 de 15/11 nos Açores = 00:30 de 16/11 em Lisboa: «hoje» é o dia de Lisboa.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-16T00:30:00Z'));
    const data: CalendarData = {
      tasks: [task(1, 'Relatório de BD', '2026-11-20T23:59:00.000Z')],
      assessments: [],
      blocks: [],
    };
    useCalendar.mockReturnValue({ data, error: null, refetch: vi.fn(), isFetching: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    useCalendar.mockReset();
  });

  const mount = () =>
    render(
      <MemoryRouter>
        <CalendarView />
      </MemoryRouter>,
    );

  it('pede as semanas completas do mês, da meia-noite de Lisboa à meia-noite de Lisboa', () => {
    mount();
    // Novembro de 2026: de segunda 26/10 a domingo 6/12 (inclusive)
    expect(useCalendar).toHaveBeenLastCalledWith('2026-10-26T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('novembro de 2026');
    expect(screen.getAllByRole('button', { name: /^(segunda|terça|quarta|quinta|sexta|sábado|domingo)/ })).toHaveLength(
      42,
    );
  });

  it('o prazo às 23:59 de Lisboa fica no dia 20, não no 21', async () => {
    mount();
    expect(screen.getByRole('button', { name: 'sexta-feira, 20 de novembro, 1 item' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'sábado, 21 de novembro' })).toBeInTheDocument();
    // «Hoje» é 16/11 (Lisboa), já selecionado
    expect(screen.getByRole('button', { name: 'segunda-feira, 16 de novembro' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    vi.useRealTimers();
    await userEvent.click(screen.getByRole('button', { name: 'sexta-feira, 20 de novembro, 1 item' }));
    const day = screen.getByRole('region', { name: 'sexta-feira, 20 de novembro' });
    expect(within(day).getByText('Relatório de BD')).toBeInTheDocument();
  });

  it('mudar de mês segue o calendário de Lisboa', async () => {
    mount();
    vi.useRealTimers();
    await userEvent.click(screen.getByRole('button', { name: 'Mês seguinte' }));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('dezembro de 2026');
    // Dezembro de 2026: de segunda 30/11 a domingo 3/1
    expect(useCalendar).toHaveBeenLastCalledWith('2026-11-30T00:00:00.000Z', '2027-01-04T00:00:00.000Z');
  });
});

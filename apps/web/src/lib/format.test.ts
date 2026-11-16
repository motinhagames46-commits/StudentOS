import { describe, expect, it } from 'vitest';
import { runInAzores } from './azores';
import { dateInputToIso, isoToDateInput } from './format';

describe('datas dos formulários no fuso de Lisboa, com o browser nos Açores', () => {
  runInAzores();

  it('o prazo «20/11 23:59» grava-se como 20/11 em Lisboa, não como 21/11', () => {
    expect(dateInputToIso('2026-11-20')).toBe('2026-11-20T23:59:00.000Z');
    expect(dateInputToIso('2026-11-20', '09:00')).toBe('2026-11-20T09:00:00.000Z');
  });

  it('no verão (Lisboa em UTC+1) também', () => {
    expect(dateInputToIso('2026-07-01')).toBe('2026-07-01T22:59:00.000Z');
  });

  it('ao editar, o campo mostra o dia de Lisboa', () => {
    expect(isoToDateInput('2026-11-20T23:59:00.000Z')).toBe('2026-11-20');
    expect(isoToDateInput('2026-07-01T22:59:00.000Z')).toBe('2026-07-01');
    // 00:30 de 21/11 em Lisboa é ainda 23:30 de 20/11 nos Açores: conta o dia de Lisboa.
    expect(isoToDateInput('2026-11-21T00:30:00.000Z')).toBe('2026-11-21');
    expect(isoToDateInput(null)).toBe('');
  });

  it('ida e volta mantêm o dia', () => {
    for (const day of ['2026-03-29', '2026-10-25', '2026-12-31']) expect(isoToDateInput(dateInputToIso(day))).toBe(day);
  });
});

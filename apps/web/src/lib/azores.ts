// Só para testes: corre o ficheiro com o browser nos Açores (UTC−1, uma hora atrás de Lisboa), onde as datas que
// usassem o fuso do browser ficavam no dia errado. O Node aplica a mudança de TZ logo nos Date seguintes.
import { afterAll, beforeAll, expect } from 'vitest';

export function runInAzores() {
  const original = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'Atlantic/Azores';
    // Confirma que pegou: a 20/11/2026 os Açores estão em UTC−1 (getTimezoneOffset = +60).
    expect(new Date(2026, 10, 20).getTimezoneOffset()).toBe(60);
  });
  afterAll(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });
}

// Teclado e foco: o que o axe não vê (setas, foco perdido ao mudar de página, foco por baixo das barras fixas).
import { expect, test } from '@playwright/test';
import { apiPost, register } from './helpers';

test('mudar de página: título do separador, foco no título e ecrã no topo', async ({ page }) => {
  await register(page, 'Pedro');
  await expect(page).toHaveTitle('Hoje · StudentOS');
  await page.goto('/calendario');
  await expect(page.getByRole('button', { name: 'Exportar para o meu calendário' })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await page.getByRole('link', { name: 'Disciplinas', exact: true }).click();
  await expect(page).toHaveTitle('Disciplinas · StudentOS');
  await expect(page.getByRole('heading', { level: 1, name: 'Disciplinas' })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // «Voltar» devolve a página onde estava, sem saltar para o topo.
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test('Privacidade, a partir do fundo da página de entrada, abre no topo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Privacidade' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacidade' })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('as setas mudam o filtro das tarefas e a vista do calendário', async ({ page }) => {
  await register(page, 'Quim');
  await page.goto('/tarefas');
  await page.getByRole('radio', { name: 'Por fazer' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Concluídas' })).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Concluídas' })).toBeChecked();

  // No Calendário, mudar de vista troca o conteúdo todo: o foco tem de ficar no controlo.
  await page.goto('/calendario');
  await page.getByRole('radio', { name: 'Semana' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Mês' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: 'Semana' })).toBeFocused();
});

test('com o teclado em ecrã pequeno, o foco nunca fica por baixo das barras', async ({ page }) => {
  await register(page, 'Rui');
  for (let i = 1; i <= 12; i++) await apiPost(page, '/tasks', { title: `Tarefa ${i}` });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/tarefas');
  await expect(page.getByRole('checkbox', { name: /Tarefa 12"/ })).toBeVisible();
  await page.getByRole('radio', { name: 'Por fazer' }).focus();
  const hidden: string[] = [];
  const covered = () =>
    page.evaluate(() => {
      const el = document.activeElement!;
      if (!el.closest('main')) return null;
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const label = el.getAttribute('aria-label') ?? el.textContent;
      return top && (el.contains(top) || top.contains(el)) ? '' : `${label} (y ${Math.round(r.y)})`;
    });
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(key);
      const result = await covered();
      if (result === null) break;
      if (result) hidden.push(`${key}: ${result}`);
    }
  }
  expect(hidden).toEqual([]);
});

test('menu «Mais»: o foco entra no menu e volta ao botão com Esc', async ({ page }) => {
  await register(page, 'Sara');
  await page.setViewportSize({ width: 375, height: 667 });
  const more = page.getByRole('button', { name: 'Mais' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Mais secções' }).getByRole('link').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
});

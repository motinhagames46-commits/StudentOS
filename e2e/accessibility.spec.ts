// Verificação de acessibilidade com axe (secção 14): sem violações sérias ou críticas.
import { expect, test } from '@playwright/test';
import { apiPost, expectNoSeriousViolations, register } from './helpers';

test.describe('acessibilidade (axe)', () => {
  let disciplineId: number;

  test.beforeEach(async ({ page }) => {
    await register(page, 'Bruno');

    // Dados para as páginas não estarem vazias
    const d = await apiPost<{ id: number }>(page, '/disciplines', { name: 'Matemática Discreta', code: 'MD', ects: 6 });
    disciplineId = d.id;
    await apiPost(page, `/disciplines/${d.id}/assessments`, { name: 'Teste 1', type: 'TEST', weight: 30, score: 12 });
    await apiPost(page, `/disciplines/${d.id}/assessments`, { name: 'Teste 2', type: 'TEST', weight: 30, score: 15 });
    await apiPost(page, `/disciplines/${d.id}/assessments`, { name: 'Exame', type: 'EXAM', weight: 40, minScore: 8 });
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await apiPost(page, '/tasks', {
      title: 'Fichas de exercícios',
      disciplineId: d.id,
      dueDate: tomorrow,
      priority: 'HIGH',
    });
    // Uma tarefa concluída: o texto riscado também tem de se ler.
    const done = await apiPost<{ id: number }>(page, '/tasks', { title: 'Inscrição no exame', dueDate: tomorrow });
    const res = await page.request.patch(`/api/tasks/${done.id}`, { data: { status: 'DONE' } });
    expect(res.ok()).toBe(true);
  });

  test('painel', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Fichas de exercícios', { exact: true })).toBeVisible();
    // A sugestão inclui a tarefa mesmo sem duração estimada e pede a duração (inclui o link na verificação axe)
    await expect(page.getByRole('link', { name: 'Indicar duração' })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('modo noite: painel, tarefas e disciplina com contraste AA', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Modo noite' }).filter({ visible: true }).click();
    // Recarregar: a escolha fica guardada e é aplicada antes da primeira pintura (public/theme.js), e o axe não
    // mede cores a meio da transição do clique.
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByText('Fichas de exercícios', { exact: true })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.goto('/tarefas');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('checkbox', { name: /Fichas de exercícios/ })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.goto(`/disciplinas/${disciplineId}`);
    await expect(page.getByText('Para passar precisas de 8,0')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('tarefas', async ({ page }) => {
    await page.goto('/tarefas');
    await expect(page.getByRole('checkbox', { name: /Fichas de exercícios/ })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('radio', { name: 'Concluídas' }).click();
    await expect(page.getByRole('checkbox', { name: 'Reabrir "Inscrição no exame"' })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('detalhe da disciplina', async ({ page }) => {
    await page.goto(`/disciplinas/${disciplineId}`);
    await expect(page.getByText('Para passar precisas de 8,0')).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('calendário (semana)', async ({ page }) => {
    await apiPost(page, '/schedule-blocks', {
      title: 'Aula de Matemática',
      startAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      endAt: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      disciplineId,
    });
    await page.goto('/calendario');
    await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('radio', { name: 'Mês' }).click();
    await expect(page.getByRole('button', { name: 'Mês seguinte' })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test('plano de estudo com proposta', async ({ page }) => {
    await page.request.put('/api/preferences/study', {
      data: {
        sessionMinutes: 50,
        minSessionMinutes: 25,
        breakMinutes: 10,
        maxDailyMinutes: 180,
        availability: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startMinute: 480, endMinute: 1320 })),
      },
    });
    await apiPost(page, '/tasks', { title: 'Relatório', estimatedMinutes: 90, disciplineId });
    await page.goto('/plano');
    await page.getByRole('button', { name: 'Gerar plano (7 dias)' }).click();
    await expect(page.getByText(/Proposta de plano/)).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  for (const [name, path, heading] of [
    ['disciplinas', '/disciplinas', 'Disciplinas'],
    ['importar', '/importar', 'Importar horário'],
    ['preferências', '/preferencias', 'Preferências de estudo'],
    ['integrações', '/integracoes', 'Integrações'],
    ['modo foco', '/sessoes', 'Sessões de estudo'],
    ['conta', '/conta', 'Conta'],
  ] as const) {
    test(name, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expectNoSeriousViolations(page);
    });
  }
});

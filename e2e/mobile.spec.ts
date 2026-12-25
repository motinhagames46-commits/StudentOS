// Regras que só se veem num telemóvel (projeto «telemovel», WebKit): zoom do iOS, alvos de toque e o que fica
// escondido fora do ecrã.
import { expect, test } from '@playwright/test';
import { apiPost, register } from './helpers';

test('os campos têm 16 px ou mais (abaixo disso o iOS aproxima a página ao tocar) e nada transborda', async ({
  page,
}) => {
  await register(page, 'Marta');
  const d = await apiPost<{ id: number }>(page, '/disciplines', { name: 'Redes', code: 'RC' });
  await apiPost(page, `/disciplines/${d.id}/assessments`, { name: 'Teste', type: 'TEST', weight: 50 });

  const check = async (where: string) => {
    const small = await page.locator('input:visible, select:visible, textarea:visible').evaluateAll((fields) =>
      fields
        .filter((f) => !['checkbox', 'radio', 'color', 'file'].includes((f as HTMLInputElement).type))
        .filter((f) => parseFloat(getComputedStyle(f).fontSize) < 16)
        .map((f) => f.outerHTML.slice(0, 80)),
    );
    expect(small, where).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `scroll horizontal em ${where}`).toBeLessThanOrEqual(0);
  };

  await page.goto('/tarefas');
  await page.getByLabel('Nova tarefa').fill('Relatório'); // os campos opcionais aparecem com o título
  await expect(page.getByLabel('Prazo')).toBeVisible();
  await check('tarefas');
  await page.goto(`/disciplinas/${d.id}`);
  await page.getByRole('button', { name: 'Adicionar avaliação' }).click();
  await expect(page.getByLabel('Nota que quero')).toBeVisible();
  await check('disciplina');
  await page.goto('/calendario');
  await page.getByRole('button', { name: 'Compromisso fixo' }).click();
  await check('calendário');
  await page.goto('/conta');
  await expect(page.getByRole('heading', { level: 1, name: 'Conta' })).toBeVisible();
  await check('conta');
  await page.goto('/preferencias');
  await expect(page.getByRole('heading', { level: 1, name: 'Preferências de estudo' })).toBeVisible();
  await check('preferências');
});

test('em Tarefas vê-se logo a lista; a caixa de concluir e as listas de seleção têm alvo para o dedo', async ({
  page,
}) => {
  await register(page, 'Nuno');
  await apiPost(page, '/tasks', { title: 'Ler capítulo 1' });
  await page.goto('/tarefas');
  const checkbox = page.getByRole('checkbox', { name: 'Marcar "Ler capítulo 1" como concluída' });
  await expect(checkbox).toBeInViewport({ ratio: 1 });
  const box = (await checkbox.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  expect((await page.getByLabel('Ordenar por').boundingBox())!.height).toBeGreaterThanOrEqual(40);

  // Os campos opcionais aparecem com o título; a disciplina que se mantém para a tarefa seguinte fica à vista.
  const { id } = await apiPost<{ id: number }>(page, '/disciplines', { name: 'Física', code: 'FIS' });
  await page.reload();
  const estimate = page.getByLabel(/^Duração/);
  await expect(estimate).toBeHidden();
  await page.getByLabel('Nova tarefa').fill('Exercícios');
  await expect(estimate).toBeVisible();
  const discipline = page.locator('form').getByLabel('Disciplina');
  await discipline.selectOption(String(id));
  await page.getByRole('button', { name: 'Adicionar' }).click();
  await expect(page.getByRole('checkbox', { name: 'Marcar "Exercícios" como concluída' })).toBeVisible();
  await expect(discipline).toBeVisible();
  await expect(discipline).toHaveValue(String(id));
});

test('tocar numa aula mostra os detalhes no ecrã; «Cancelar só esta» pode desfazer-se', async ({ page }) => {
  await register(page, 'Olga');
  // Aula semanal que começou hoje ao meio-dia (Lisboa), para estar sempre no dia aberto do calendário.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date());
  const until = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(Date.now() + 21 * 86_400_000);
  await apiPost(page, '/schedule-blocks', {
    title: 'Aula de Redes',
    startAt: `${today}T12:00:00.000Z`,
    endAt: `${today}T13:00:00.000Z`,
    repeatWeeklyUntil: until,
  });
  // A meio da aula: a linha do «agora» passa mesmo por cima dela e não pode apanhar o toque.
  await page.clock.setFixedTime(`${today}T12:30:00.000Z`);
  await page.goto('/calendario');
  const lesson = page.getByRole('button', { name: /^Aula de Redes,/ });
  await lesson.click();
  const cancelOne = page.getByRole('button', { name: 'Cancelar só esta' });
  await expect(cancelOne).toBeInViewport({ ratio: 1 });
  // Inteiro e acima da barra de separadores.
  const bar = (await page.getByRole('navigation', { name: 'Navegação principal' }).boundingBox())!;
  const button = (await cancelOne.boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(bar.y);

  await cancelOne.click();
  await expect(lesson).toBeHidden();
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(lesson).toBeVisible();
});

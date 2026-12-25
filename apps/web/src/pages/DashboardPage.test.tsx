import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/Toast';
import { DashboardPage } from './DashboardPage';

afterEach(() => vi.unstubAllGlobals());

it('pede o plano de hoje e a sugestão logo, sem esperar pela resposta do painel', async () => {
  const requested: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      requested.push(url.split('?')[0]!);
      return new Promise<Response>(() => {}); // nenhum pedido responde
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(requested).toContain('/api/dashboard'));
  expect(requested).toEqual(expect.arrayContaining(['/api/planner/sessions', '/api/planner/suggestion']));
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { noteServerVersion } from '../lib/appVersion';
import { NewVersionBanner } from './NewVersionBanner';
import { ToastProvider } from './Toast';

afterEach(() => vi.useRealTimers());

it('o aviso de versão nova espera pela pessoa e pode ser fechado', () => {
  vi.useFakeTimers();
  render(
    <ToastProvider>
      <NewVersionBanner />
    </ToastProvider>,
  );
  expect(screen.queryByText(/versão nova/)).not.toBeInTheDocument();
  act(() => noteServerVersion(new Response(null, { headers: { 'X-App-Version': 'nova' } }), 'antiga'));
  act(() => {
    vi.advanceTimersByTime(60 * 60 * 1000);
  });
  expect(screen.getByRole('status')).toHaveTextContent('Há uma versão nova do StudentOS.');
  expect(screen.getByRole('button', { name: 'Recarregar' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
  expect(screen.queryByText(/versão nova/)).not.toBeInTheDocument();
});

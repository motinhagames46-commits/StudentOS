import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

function Broken(): never {
  throw new Error('asserção ! errada');
}

beforeEach(() => {
  // O React e o componentDidCatch registam o erro na consola: aqui é esperado.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('um erro ao desenhar mostra «Algo correu mal» em português, não um ecrã branco', async () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });
  render(
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>,
  );
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('Algo correu mal');
  expect(alert).toHaveTextContent('O que já guardaste está seguro');
  expect(screen.getByRole('link', { name: 'Ir para o painel' })).toHaveAttribute('href', '/');
  await userEvent.click(screen.getByRole('button', { name: 'Recarregar' }));
  expect(reload).toHaveBeenCalledTimes(1);
});

it('sem erro, mostra a página', () => {
  render(
    <ErrorBoundary>
      <p>Painel</p>
    </ErrorBoundary>,
  );
  expect(screen.getByText('Painel')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('ao mudar de página (resetKey), o aviso sai e a página nova aparece', () => {
  const { rerender } = render(
    <ErrorBoundary resetKey="/tarefas">
      <Broken />
    </ErrorBoundary>,
  );
  expect(screen.getByRole('alert')).toBeInTheDocument();
  rerender(
    <ErrorBoundary resetKey="/calendario">
      <p>Calendário</p>
    </ErrorBoundary>,
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByText('Calendário')).toBeInTheDocument();
});

import { AlertCircle } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { Button } from './ui';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Muda ao navegar (o caminho da página): uma página com erro não deixa as outras presas no aviso. */
  resetKey?: string;
  /** Sem o layout à volta (erro no topo da app): ocupa o ecrã. */
  fullPage?: boolean;
}

/**
 * Um erro ao desenhar uma página (um ficheiro da app que falha duas vezes, um dado inesperado) mostrava o ecrã em
 * branco. Aqui fica um aviso em português com «Recarregar». Os dados do estudante estão no servidor: recarregar não
 * perde nada do que já foi guardado.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  // Sem componentDidCatch: o próprio React já escreve o erro na consola do browser.

  override componentDidUpdate(previous: ErrorBoundaryProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={this.props.fullPage ? 'flex min-h-dvh items-center justify-center bg-stone-50 px-4' : 'py-10'}>
        <div
          role="alert"
          className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-stone-200 bg-white px-6 py-8 text-center"
        >
          <AlertCircle aria-hidden="true" className="size-6 text-red-700" />
          <h1 className="text-lg font-semibold text-stone-900">Algo correu mal</h1>
          <p className="text-sm text-stone-600">
            Não foi possível mostrar esta página. O que já guardaste está seguro; recarregar costuma resolver.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => window.location.reload()}>Recarregar</Button>
            <a
              href="/"
              className="inline-flex items-center rounded-xl px-3 py-2 text-sm font-medium text-accent hover:underline"
            >
              Ir para o painel
            </a>
          </div>
        </div>
      </div>
    );
  }
}

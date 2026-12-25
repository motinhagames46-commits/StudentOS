import { useEffect } from 'react';

/** Título do separador do browser (e o que o leitor de ecrã lê ao mudar de separador). */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · StudentOS`;
    return () => {
      document.title = 'StudentOS';
    };
  }, [title]);
}

import { useEffect, useRef } from 'react';
import { useNavigationType } from 'react-router';
import { usePageTitle } from '../hooks/usePageTitle';

// Distingue «Voltar» da primeira página: para o router, as duas são POP.
let wentBack = false;
window.addEventListener('popstate', () => {
  wentBack = true;
});

/**
 * Título de uma página da app. Ao mudar de página, o ecrã volta ao topo e o foco vem para aqui, como numa página
 * carregada pelo browser: sem isto, o foco perdia-se e a página nova abria a meio.
 */
export function PageTitle({
  children,
  documentTitle = children,
  className,
}: {
  children: string;
  documentTitle?: string;
  className: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const navigation = useNavigationType();
  usePageTitle(documentTitle);

  useEffect(() => {
    if (navigation === 'POP' && !wentBack) return; // aberta pelo browser: o foco e a posição são os dele
    // Em «Voltar», a posição anterior é reposta pelo browser.
    if (navigation !== 'POP') window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    // Só quando o título aparece: mudar de pesquisa ou de âncora na mesma página não rouba o foco.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <h1 ref={heading} tabIndex={-1} className={`text-stone-900 outline-none ${className}`}>
      {children}
    </h1>
  );
}

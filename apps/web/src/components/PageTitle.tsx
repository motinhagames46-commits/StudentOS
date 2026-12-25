import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { usePageTitle } from '../hooks/usePageTitle';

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
  const { key } = useLocation();
  const navigation = useNavigationType();
  usePageTitle(documentTitle);

  useEffect(() => {
    if (key === 'default') return; // primeira página: o browser já tratou do foco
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

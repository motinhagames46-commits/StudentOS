# Design e acessibilidade

## Direção

Estudantes do ensino superior, muitos sobretudo no telemóvel (ver [`PRODUCT.md`](../PRODUCT.md)). Interface em português de Portugal e "informação primeiro": o painel responde às três perguntas do produto sem cliques extra (especificação §13). Desde 2026-10-30 o visual é claro e limpo, com o Instagram como referência de tom, e usa Liquid Glass só na camada de navegação; substitui o estilo Gentelella de 2026-10-25. Pesquisa, fontes e decisões em [`research/interface-moderna.md`](research/interface-moderna.md).

## Sistema existente

- Fonte de verdade dos tokens: [`apps/web/src/index.css`](../apps/web/src/index.css) (`@theme` do Tailwind 4). Um só acento, `--color-accent` (#0F7F6B, botões, ligações e foco), derivado do verde-azulado da marca e escurecido até AA, com `-hover`, `-soft` (fundos) e `-ink` (texto sobre `-soft`); escolha e contrastes em [`research/cores.md`](research/cores.md). `--color-field` (#8A837D) é o contorno de campos, caixas e opções nos dois temas, com pelo menos 3:1 (WCAG 1.4.11). Neutros `stone` e a fonte do sistema (pilha por defeito do Tailwind). Outros tokens: `brand` (#1ABB9C, **só decorativo**: barras de progresso, 2,4:1 sobre branco), `page` (#F5F5F4, o fundo) e `panel-border` (#E7E5E4, a linha dos cartões). Não usar cores por defeito do Tailwind (`blue-*`, `indigo-*`) para destaque.
- Texto diretamente sobre o fundo `page` usa `stone-600` ou mais escuro: `stone-500` fica abaixo de 4,5:1. `stone-400` nunca é texto, nem no que está concluído ou fora do mês (2,5:1): só ícones decorativos.
- `Card` é o cartão de conteúdo em toda a app (cantos de 16 px, linha fina, sombra mínima, fundo sólido); `collapsible` acrescenta o botão de recolher (`aria-expanded`), com a escolha guardada só no browser. Botões em cápsula, campos com cantos de 12 px, etiquetas em pílula.
- Modo noite: as mesmas classes, com as variáveis de cor redefinidas em `:root[data-theme='dark']` (`index.css`); o tema aplica-se antes da primeira pintura (`public/theme.js`) e troca-se no botão «Modo noite» das barras superiores (`lib/theme.ts`). Cores novas têm de ter valor nos dois temas: usa os tokens e as paletas já redefinidas (`stone`, `red`, `amber`, `green`), nunca hexadecimais fixos.
- Vidro: o utilitário `glass` (`index.css`) só na navegação que flutua sobre o conteúdo, nunca em cartões. Base quase opaca sem suporte de desfoque; sólido com `prefers-reduced-transparency` e com `prefers-contrast: more`. Texto sobre vidro em `stone-700` ou mais escuro; o item ativo leva fundo sólido `accent-soft`.
- Componentes base: [`apps/web/src/components/ui.tsx`](../apps/web/src/components/ui.tsx) (Button, IconButton, TextField, SelectField, Card, PageHeader, EmptyState, ErrorState, FormError, Skeleton, LoadingList, Badge, DisciplineChip). Reutiliza-os antes de criar novos.
- Cores por disciplina só como acento (barra do cartão, ponto), nunca como único portador de informação. Estado "Em risco" com texto, não só cor.
- Não há biblioteca de componentes externa (shadcn ou similar).

- Ícones (conselho de 2026-11-02): um «S» geométrico branco sobre o verde-azulado da marca, sem fonte; as três linhas de antes liam-se como um menu. Saem todos de um só desenho em `scripts/icons.mjs` (`node scripts/icons.mjs`, com o Chromium do Playwright), e os ficheiros gerados ficam versionados em `apps/web/public`:
  - `favicon.ico` (16, 32 e 48) e `favicon.svg`;
  - `apple-touch-icon.png` (180, fundo opaco);
  - `icon-192.png`, `icon-512.png` e `icon-maskable-512.png`.
- `manifest.webmanifest` com `display: standalone`: adicionada ao ecrã principal, a app abre sem a barra do browser. Não há service worker. Sem o botão Voltar do browser, cada página de detalhe tem o seu «Voltar», e as outras chegam-se pelos separadores. No iOS, a app instalada tem cookies próprios: inicia-se sessão uma vez dentro dela.

## Interação

- HTML semântico, navegação por teclado, foco visível global (`:focus-visible` com contorno na cor de destaque em `index.css`).
- Mudar de página (`PageTitle`, usado pelo `PageHeader`): o separador do browser diz «Página · StudentOS», o ecrã volta ao topo e o foco vai para o título; em «Voltar», a posição anterior mantém-se. O menu «Mais» recebe o foco ao abrir e devolve-o ao botão com Esc. Escolhas lado a lado usam o `SegmentedControl` (rádios nativos, para as setas funcionarem), não botões com `role`. Nas revisões, o foco segue para a correção e para a pergunta seguinte. Provado em `e2e/focus.spec.ts` e, nas revisões, em `ReviewsPage.test.tsx`.
- Telemóvel: campos com 16 px (uma só regra em `index.css`; abaixo disso o iOS aproxima a página ao tocar), caixa de concluir tarefa com 44 px de alvo, e `SelectField` com seta própria (com a lista nativa, o Safari ignora a altura mínima). O que abre fora do ecrã recebe o foco (detalhes de uma aula), e o `scroll-padding` afasta-o das barras fixas. No formulário de tarefas, os campos opcionais só aparecem depois de haver título, para a lista ficar à vista.
- Campos com `<label>` associado; erros por campo junto ao campo (`TextField error`), erros gerais com `FormError` (`role="alert"`).
- Operações assíncronas: botões com `loading` (evitam duplo envio); mensagens de sucesso com `role="status"`.
- Avisos da app (`components/Toast.tsx`, nunca `alert`/`confirm` do browser): região `aria-live`, não roubam o foco e o tempo pára com o rato ou o foco em cima (WCAG 2.2.1). Marcar tarefas é otimista (aparece logo e volta atrás com aviso se falhar). «Cancelar só esta» (uma aula de uma série) também tem «Desfazer». O aviso de versão nova usa estes avisos e fica até a pessoa recarregar ou fechar. Eliminar tarefas usa «Desfazer» durante 10 s: o pedido só sai quando o aviso fecha, por isso fechar a página não apaga nada. Pedidos com mais de 3 s mostram «A ligar ao servidor…». As restantes eliminações usam o diálogo da app (`components/ConfirmDialog.tsx`, `<dialog>` nativo): foco em «Cancelar», Esc cancela, e eliminar uma disciplina diz quantas avaliações, notas e faltas são apagadas.
- Movimento (conselho de 2026-11-02): animam-se só as entradas do que aparece, com opacidade e uma deslocação curta, em CSS (`--animate-rise`, `--animate-fade` e `--animate-pop` em `index.css`):
  - o diálogo e o fundo dele;
  - os avisos e o popover dos alertas;
  - o visto de uma tarefa marcada como feita.
- Até 200 ms, com a curva `cubic-bezier(0.2, 0, 0, 1)`, sempre com `motion-safe:`. As saídas são imediatas, para nada ficar por cima a apanhar toques.
- Não há transições entre páginas: a troca de separador é instantânea, como numa app nativa, e o código das páginas dos separadores descarrega em segundo plano (`lib/preloadTabs.ts`).
- Não se animam listas, cartões, números, a passagem de skeleton a conteúdo, nem a barra de vidro.
- Os E2E correm com «reduzir movimento» (`reducedMotion: 'reduce'`); `e2e/confirm-dialog.spec.ts` tem um teste com as animações ligadas.

## Layout e revisão

- Navegação (conselho de 2026-11-02): quatro separadores, cada um com as suas subpáginas. O separador fica ativo nelas, com `aria-current="true"`; na própria página é `"page"`.
  - **Hoje** é o painel; Tarefas abre-se a partir dele.
  - **Calendário** inclui o Plano de estudo (botão no cabeçalho).
  - **Disciplinas** inclui os semestres e o simulador.
  - **Estudar** (`/estudar`) junta o modo foco e, nas contas com IA, Revisões, Documentos e Assistente. Sem IA, o separador vai direto ao modo foco.
  - As Definições ficam à parte: Finanças (só com IA), Preferências, Importar horário, Integrações e Conta.
- Mobile < 768 px (`md`): cabeçalho de vidro fixo no topo com modo noite, sino e sair. Em baixo, uma barra de vidro flutuante com os 4 separadores e «Mais», que abre as Definições num menu também de vidro.
- Desktop: barra lateral branca de 244 px (os 4 separadores, «Definições» e «Terminar sessão»; item ativo a negrito com fundo claro), barra superior de vidro de 64 px com alertas, utilizador e semestre, e conteúdo com largura máxima. Avisos e barras fixas no telemóvel ficam acima da barra de separadores. Os separadores da linha de estatísticas só aparecem com 4 colunas.
- Página de entrada (`/` sem sessão): só afirmações verificáveis na app, sem testemunhos, números de utilizadores, preços nem urgência (regras e fontes em [`research/onboarding-e-landing.md`](research/onboarding-e-landing.md)). A captura `apps/web/public/landing/painel.jpg` usa uma conta de teste com dados de exemplo e regenera-se com `npm run build` seguido de `SCREENSHOTS=1 npx playwright test -c e2e/playwright.config.ts screenshots`.
- Estados obrigatórios em cada ecrã: carregamento (skeleton), vazio (com ação sugerida), erro (com "Tentar novamente").
- Revisões feitas: axe sem violações sérias/críticas em painel, tarefas, disciplinas, disciplina, calendário, plano, importar, preferências, integrações, modo foco e conta (`e2e/accessibility.spec.ts`), na página de entrada (`e2e/landing.spec.ts`) e nos passos do questionário (`e2e/onboarding.spec.ts`). Desde 2026-12-25 com as regras do WCAG 2.2 AA e também em WebKit, o motor do iPhone, com as regras próprias do telemóvel em `e2e/mobile.spec.ts`. Não substitui um iPhone real: o zoom, o teclado e o desfoque do vidro só se confirmam aí.

## Manutenção

Alterações visuais atualizam os tokens em `index.css` ou os componentes em `ui.tsx`, e este documento quando uma regra muda. Para revisões de interface usa a skill `web-design-guidelines` (ver [`setup.md`](setup.md)).

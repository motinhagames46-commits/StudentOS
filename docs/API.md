# API REST do StudentOS

Referência dos endpoints que existem no código (`apps/api/src/routes`). Os esquemas de validação estão em `packages/shared/src/schemas.ts` e são partilhados com o frontend.

## Convenções

- Base: `/api`. Em produção a API e o frontend partilham a mesma origem.
- **Autenticação:** sessão no servidor, com o cookie `sid` (`HttpOnly`, `SameSite=Lax`, `Secure` em produção). Todas as rotas exigem sessão e respondem 401 `UNAUTHORIZED` sem ela, exceto `/api/health`, `/api/auth/register`, `/api/auth/login` e `/api/auth/logout`. Um caminho inexistente sem sessão também responde 401. Depois de 10 logins falhados para o mesmo email em 15 minutos (de qualquer IP), o login desse email aceita uma tentativa a cada 1–5 s (429 `TOO_MANY_REQUESTS` com `Retry-After`).
- **Isolamento:** cada pedido é filtrado pelo utilizador da sessão. Um recurso de outro utilizador responde **404**, como se não existisse. O `userId` nunca vem do cliente.
- **Corpo:** os pedidos que alteram dados têm de ser JSON (`Content-Type: application/json`), caso contrário recebem 415. Isto protege contra CSRF com formulários simples. Limites: 100 KB em geral, 2 MB em `POST /api/imports` e 15 MB em `POST /api/documents`. Acima do limite, a resposta é 413 `PAYLOAD_TOO_LARGE`. Nas rotas privadas o corpo só é lido depois da sessão: sem ela, a resposta é 401, seja qual for o corpo.
- **Limites de pedidos**, a cada 15 minutos: 2000 por IP e 600 por conta; 30 operações pesadas por conta (gerar plano, importar, exportar, transferir e IA); 10 logins falhados por IP e email; 50 tentativas falhadas por IP nas operações com palavra-passe ou código. Contas novas: 20 por IP e por hora. Acima do limite, a resposta é 429 `TOO_MANY_REQUESTS`, no formato de erro comum.
- **Datas:** ISO 8601 em UTC na API. A interface usa o fuso `Europe/Lisbon`.
- **Identificador de pedido:** cada resposta traz o cabeçalho `X-Request-Id`, que também vem no corpo dos erros.

### Formato de erro

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Verifica os campos assinalados.",
    "requestId": "f3b1…",
    "details": [{ "path": "title", "message": "O título é obrigatório" }]
  }
}
```

O campo `details` só aparece em erros de validação. Nunca contém stack traces, tokens nem variáveis de ambiente.

## Saúde

| Método | Caminho       | Descrição                                                                                                                         |
| ------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/health` | `{ "status": "ok" }` depois de um `SELECT 1` à base de dados; 503 `{ "status": "unavailable" }` se falhar ou demorar mais de 5 s. |

## Autenticação e conta

| Método | Caminho                | Descrição                                                                                                                              |
| ------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/auth/register`   | Cria a conta e inicia sessão (201).                                                                                                    |
| POST   | `/api/auth/login`      | Inicia sessão. Cria um token novo a cada login (rotação).                                                                              |
| POST   | `/api/auth/logout`     | Revoga a sessão atual.                                                                                                                 |
| POST   | `/api/auth/logout-all` | Revoga todas as sessões da conta.                                                                                                      |
| GET    | `/api/auth/me`         | Utilizador autenticado.                                                                                                                |
| GET    | `/api/me`              | Perfil e semestre ativo.                                                                                                               |
| GET    | `/api/me/sessions`     | Sessões ativas (dispositivos), sem o hash do token.                                                                                    |
| DELETE | `/api/me/sessions/:id` | Revoga uma sessão.                                                                                                                     |
| GET    | `/api/me/export`       | Exportação de todos os dados em JSON (RGPD), sem hashes nem tokens.                                                                    |
| GET    | `/api/me/calendar.ics` | Plano em iCalendar para importar no Google, Apple ou Outlook (ver abaixo). Descarregado como ficheiro, só com a sessão iniciada.       |
| POST   | `/api/me/password`     | Muda a palavra-passe. Corpo: `{ "currentPassword", "newPassword" }`. Termina todas as sessões e abre uma nova neste dispositivo (204). |
| DELETE | `/api/me`              | Elimina a conta e todos os dados. Corpo: `{ "confirmEmail", "password" }`.                                                             |

### Exportação para calendário (`GET /api/me/calendar.ics`)

Gera a pedido um ficheiro `text/calendar` (RFC 5545) com `Content-Disposition: attachment` e `Cache-Control: no-store`. Não fica guardado no servidor e não existe link público nem token de subscrição: o ficheiro só se obtém com a sessão iniciada. Contém apenas os dados do próprio utilizador, de hoje em diante (dia civil de Lisboa):

| Evento                     | Critério                                                                 | Forma                                                      | Lembrete (`VALARM`)         | `UID`                            |
| -------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------- | --------------------------- | -------------------------------- |
| `Estudar · PW · Relatório` | Sessões planeadas que ainda não acabaram, sem as retiradas (`CANCELLED`) | Hora exata, `DTSTART;TZID=Europe/Lisbon`                   | 30 min antes (`-PT30M`)     | `planned-session-<id>@studentos` |
| `Avaliação · PW · Exame`   | Avaliações com data                                                      | Dia inteiro (`VALUE=DATE`, dia de Lisboa), não ocupa o dia | Véspera às 09:00 (`-PT15H`) | `assessment-<id>@studentos`      |
| `Prazo · PW · Relatório`   | Tarefas por fazer (`TODO`) com prazo                                     | Dia inteiro, como as avaliações                            | Véspera às 09:00 (`-PT15H`) | `task-<id>@studentos`            |

Avaliações e prazos são de dia inteiro porque os formulários só pedem a data (a hora guardada é técnica). O ficheiro inclui o `VTIMEZONE` de `Europe/Lisbon`; o texto é escapado (`\\`, `\;`, `\,`, `\n`) e as linhas são dobradas a 75 octetos sem partir caracteres UTF-8. O `UID` é estável, por isso os calendários que o respeitam atualizam o evento em vez de o duplicar quando o ficheiro é importado outra vez. Gerador: `apps/api/src/lib/ics-export.ts`; testes: `apps/api/test/calendar-export.test.ts`.

## Semestres, disciplinas e avaliações

| Método       | Caminho                                  | Descrição                                                                                                                      |
| ------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| GET/POST     | `/api/semesters`                         | Listar ou criar semestres.                                                                                                     |
| PATCH/DELETE | `/api/semesters/:id`                     | Editar (incluindo escolher o semestre ativo) ou eliminar.                                                                      |
| GET          | `/api/disciplines?semesterId=&archived=` | Por omissão, só as disciplinas ativas. Com `archived=true`, só as arquivadas.                                                  |
| POST         | `/api/disciplines`                       | Criar. Sem `semesterId`, a disciplina fica no semestre ativo.                                                                  |
| GET/DELETE   | `/api/disciplines/:id`                   | Consultar ou eliminar. Ao eliminar, as avaliações vão também e as tarefas ficam sem disciplina.                                |
| PATCH        | `/api/disciplines/:id`                   | Editar. `{ "archived": true }` arquiva e `false` reativa. Faltas: `absences` (inteiro ≥ 0) e `absenceLimit` (1–999 ou `null`). |
| GET          | `/api/disciplines/:id/grades?target=`    | Médias, estado e nota necessária no exame.                                                                                     |
| GET/POST     | `/api/disciplines/:id/assessments`       | Listar ou criar avaliações. A soma dos pesos não pode passar de 100 %, nem com pedidos em simultâneo.                          |
| PATCH/DELETE | `/api/assessments/:id`                   | Editar ou eliminar uma avaliação.                                                                                              |

## Tarefas

| Método           | Caminho          | Descrição                                                                                                                                                                                                  |
| ---------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET              | `/api/tasks`     | Filtros: `status`, `priority`, `disciplineId`, `from`, `to` e `q`. A pesquisa `q` procura no título e na descrição, sem distinguir acentos nem maiúsculas. Ordenação: `sort=dueDate\|priority\|createdAt`. |
| POST             | `/api/tasks`     | Criar. `estimatedMinutes` é opcional e é usado pelo planeador.                                                                                                                                             |
| GET/PATCH/DELETE | `/api/tasks/:id` | Consultar, editar ou eliminar. Mudar para `DONE` preenche `completedAt`.                                                                                                                                   |

## Painel, estatísticas, calendário e alertas

| Método | Caminho                   | Descrição                                                                                                                         |
| ------ | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/dashboard`          | Próximos 7 dias, tarefas em atraso, avaliações próximas e disciplinas ativas com as médias (sem média do curso desde 2026-11-02). |
| GET    | `/api/stats?days=`        | De 1 a 90 dias (7 por omissão). Inclui o tempo de foco por disciplina e por dia, já sem as pausas, e o progresso das tarefas.     |
| GET    | `/api/calendar?from=&to=` | Prazos, avaliações e blocos do horário. O intervalo vai até 62 dias.                                                              |
| GET    | `/api/alerts`             | Tarefas e avaliações nas próximas 48 horas.                                                                                       |

## Sessões de estudo (modo foco)

| Método | Caminho                          | Descrição                                                                                                                                                            |
| ------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/study-sessions?from=&to=`  | Histórico.                                                                                                                                                           |
| POST   | `/api/study-sessions/start`      | Inicia uma sessão. Corpo: `{ disciplineId?, plannedSessionId?, targetMinutes? (5–180), breakMinutes? (0–60) }`. Só pode haver uma sessão em curso de cada vez (409). |
| POST   | `/api/study-sessions/:id/pause`  | Pausa a sessão. O estado fica no servidor (`pausedAt`).                                                                                                              |
| POST   | `/api/study-sessions/:id/resume` | Retoma a sessão e soma a pausa a `pausedSeconds`.                                                                                                                    |
| POST   | `/api/study-sessions/:id/stop`   | Termina a sessão. Uma pausa em curso conta até ao fim. Corpo opcional: `{ notes }`.                                                                                  |

O tempo de foco de uma sessão é `endedAt − startedAt − pausedSeconds`. Ao atingir `targetMinutes`, a interface sugere uma pausa, mas não termina a sessão.

## Horário e importação

| Método       | Caminho                          | Descrição                                                                                                                                           |
| ------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET          | `/api/schedule-blocks?from=&to=` | Ocorrências no intervalo. As séries guardam a RRULE e são expandidas em hora local.                                                                 |
| POST         | `/api/schedule-blocks`           | Cria um bloco manual, único ou semanal.                                                                                                             |
| PATCH/DELETE | `/api/schedule-blocks/:id`       | Editar ou eliminar a série.                                                                                                                         |
| POST         | `/api/schedule-blocks/:id/skip`  | Cancela só uma ocorrência (`{ occurrenceStart }`).                                                                                                  |
| DELETE       | `/api/schedule-blocks/:id/skip`  | Repõe essa ocorrência («Desfazer»; `{ occurrenceStart }`).                                                                                          |
| POST         | `/api/imports`                   | Analisa um ficheiro `.ics` ou `.csv` (até 1 MB) e devolve a pré-visualização. **Não grava dados académicos.**                                       |
| GET          | `/api/imports`                   | Histórico recente.                                                                                                                                  |
| GET          | `/api/imports/:id`               | Pré-visualização, com avisos e duplicados. Expira ao fim de 24 horas (410).                                                                         |
| POST         | `/api/imports/:id/confirm`       | Grava numa transação só os itens confirmados ou editados. Num CSV com datas ambíguas, é preciso escolher o formato (409 `DATE_FORMAT_UNCONFIRMED`). |
| DELETE       | `/api/imports/:id`               | Cancela uma pré-visualização.                                                                                                                       |
| DELETE       | `/api/imports/:id/data`          | Anula uma importação confirmada, apagando o que ela criou.                                                                                          |

## Planeador de estudo

| Método  | Caminho                              | Descrição                                                                                                                                                                                                                                                                                                                                                            |
| ------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET/PUT | `/api/preferences/study`             | Duração das sessões, pausa, limite diário e disponibilidade semanal.                                                                                                                                                                                                                                                                                                 |
| POST    | `/api/planner/preview`               | Gera uma proposta (`{ from?, days? (1–28) }`) sem alterar as sessões existentes. A proposta expira em 30 minutos. Avaliações sem tempo de estudo recebem a quota do período pelo ritmo predefinido, 60 h por disciplina × peso (`estimateSource: "pace"` nas sessões); sem semestre com datas aparecem em `unplanned` com o que falta.                               |
| POST    | `/api/planner/replan`                | Nova proposta a partir de agora. Mantém as sessões concluídas, fixadas e a decorrer.                                                                                                                                                                                                                                                                                 |
| POST    | `/api/planner/:id/confirm`           | Aplica a proposta depois de a revalidar. Sessões que já começaram ficam de fora. Se entretanto há um evento por cima, ou uma tarefa ou avaliação da proposta foi eliminada, concluída ou mudou de disciplina, responde 409 `PLAN_STALE` sem gravar nada; se expirou, 410 `PLAN_EXPIRED`; se já foi confirmada (por exemplo, noutro separador), 409 `PLAN_NOT_DRAFT`. |
| DELETE  | `/api/planner/:id`                   | Descarta a proposta.                                                                                                                                                                                                                                                                                                                                                 |
| GET     | `/api/planner/sessions?from=&to=`    | Sessões planeadas, sem as canceladas, e a proposta pendente.                                                                                                                                                                                                                                                                                                         |
| GET     | `/api/planner/suggestion`            | "O que devo estudar agora?" A explicação é recalculada no momento do pedido e começa por «Urgência alta/média/baixa». Inclui itens sem duração estimada: nesse caso `needsEstimate: true` e a mensagem pede a duração.                                                                                                                                               |
| PATCH   | `/api/planned-sessions/:id`          | Mover a sessão (fica fixada) ou fixá-la e desafixá-la.                                                                                                                                                                                                                                                                                                               |
| POST    | `/api/planned-sessions/:id/complete` | Concluir a sessão, com `actualMinutes` opcional. Não conclui a tarefa associada.                                                                                                                                                                                                                                                                                     |
| POST    | `/api/planned-sessions/:id/miss`     | Marcar como falhada. Uma sessão que ainda não começou responde 409 `NOT_STARTED`.                                                                                                                                                                                                                                                                                    |
| DELETE  | `/api/planned-sessions/:id`          | Retirar do plano.                                                                                                                                                                                                                                                                                                                                                    |

No painel, «Começar agora» aceita a sugestão (spec §11.7): chama `POST /api/study-sessions/start` com o `plannedSessionId` quando a sugestão é uma sessão planeada, ou com o `disciplineId` do item (tarefa ou avaliação), e abre as Sessões. Se já houver uma sessão em curso, o 409 leva a essa sessão em vez de criar outra.

As perguntas de repetição espaçada devidas hoje entram na proposta como sessões `type: "review"` (`itemId: 0`); depois de confirmadas são sessões planeadas com `isReview: true`, sem tarefa nem avaliação.

> **Diferença em relação ao spec §13:** o spec sugere `/api/study-sessions/:id/complete` e `/miss`. Aqui, `/api/study-sessions` regista o tempo real de foco e as sessões **planeadas** ficam em `/api/planned-sessions`. A confirmação do plano é `/api/planner/:id/confirm`, porque cada proposta tem identificador próprio.

## Transferir disciplinas para outra conta

| Método | Caminho                  | Descrição                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/transfers`         | Na conta de origem: `{ disciplineIds, includeUnlinkedBlocks? }` → `{ code, expiresAt, disciplines }` (201). Código de 8 caracteres, válido 30 minutos, de uso único; só o SHA-256 fica guardado.                                                                                                                                                                                                                          |
| POST   | `/api/transfers/preview` | Na conta de destino: `{ code }` → nome da conta de origem, disciplinas, contagens, duplicados e conflitos. Não grava nada.                                                                                                                                                                                                                                                                                                |
| POST   | `/api/transfers/accept`  | Na conta de destino: transfere numa transação. As avaliações acompanham as disciplinas; tarefas, aulas, sessões planeadas e de estudo ligadas mudam de conta; semestre emparelhado pelo nome (ou criado). 409 `TRANSFER_CONFLICT` se já houver a mesma sigla no mesmo semestre; 409 `TRANSFER_SAME_ACCOUNT`; 404 se o código for inválido, usado ou expirado. As tentativas falhadas contam para o limite de credenciais. |

## IA (Gemini)

Só para contas em `AI_ALLOWED_USER_IDS` (pelo id da conta, não pelo email); as rotas que usam a IA exigem também a chave no servidor e consentimento (403 `AI_NOT_ENABLED`).

| Método | Rota              | Descrição                                                                                                    |
| ------ | ----------------- | ------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/ai/status`  | `NOT_ALLOWED` \| `NOT_CONFIGURED` \| `NEEDS_CONSENT` \| `ENABLED`; fora da lista, só o estado.               |
| POST   | `/api/ai/consent` | Regista o consentimento (data e versão). 403 `AI_NOT_ALLOWED` fora da lista.                                 |
| DELETE | `/api/ai/consent` | Retira o consentimento.                                                                                      |
| POST   | `/api/ai/check`   | Pedido real mínimo ao Gemini; só responde `ok` com uma resposta válida. Erros do fornecedor: 502/429 `AI_*`. |

### Documentos

Ler um documento exige a IA ativa (`AI_NOT_ENABLED`); ver, rever e eliminar os já lidos não. Documentos de outra conta dão 404.

| Método | Rota                         | Descrição                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/documents`             | `{ files: [{ filename, mimeType, data }], disciplineId? }`: 1 a 10 ficheiros JPEG/PNG/WebP/PDF em base64, até 10 MB no total (formato confirmado pelos primeiros bytes; corpo até 15 MB, lido depois da sessão). Os ficheiros ficam guardados (até 300 MB por conta e 600 MB em todas as contas juntas; 413 `DOCUMENT_STORAGE_FULL`). Responde logo **202** com o documento em `status: "PROCESSING"`; o Gemini lê-o em segundo plano (transcrição, datas propostas, excertos com vetores) e o documento passa a `READY`, ou a `FAILED` com `failureReason`. Lê-se um documento de cada vez: os outros esperam pela vez, também em `PROCESSING`. Uma leitura parada há mais de 15 min passa a `FAILED`. |
| GET    | `/api/documents`             | Lista (sem texto), com `pendingProposals`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| GET    | `/api/documents/:id`         | Texto e propostas por rever, cada uma com `match` (avaliação da disciplina com o mesmo nome) e `duplicate` (já existe no mesmo dia).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| POST   | `/api/documents/:id/read`    | «Tentar de novo» (IA ativa): volta a ler um documento FAILED com o ficheiro guardado (202, `PROCESSING`). 409 `DOCUMENT_NOT_FAILED` se já está a ser lido ou foi lido (um toque duplo também); 409 `DOCUMENT_FILE_MISSING` se não tem ficheiro guardado. No arranque do servidor, as leituras a meio passam a FAILED.                                                                                                                                                                                                                                                                                                                                                                                   |
| POST   | `/api/documents/:id/confirm` | `{ items }` escolhidos e editados: cria avaliações (com peso, até 100 % por disciplina) e tarefas, ou acrescenta a data a uma avaliação existente (`assessmentId`). Uma transação; lista vazia = ignorar todas. 409 `DOCUMENT_ALREADY_REVIEWED` na segunda vez.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| DELETE | `/api/documents/:id`         | Apaga o documento e os excertos; o que já foi gravado a partir dele fica.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

### Assistente

| Método | Rota                 | Descrição                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/assistant/ask` | `{ question, disciplineId?, history?, deep?, web? }` (IA ativa; `deep: true` = «Pensar melhor», raciocínio alto, mais lento; `web: true` = «Procurar na web»). Busca exata dos 6 excertos mais próximos da conta para escolher até 3 documentos; a IA lê os ficheiros originais deles e responde só com eles, com fontes `[n]` por documento (`mode: "documents"`). Se não chegarem, ou sem fontes válidas, `mode: "insufficient"` (sem pesquisar). Com `web: true`, só a pergunta vai para a pesquisa Google (`mode: "web"`, fontes web e `searchSuggestionsHtml`, a mostrar sem alterações). Nada é guardado. |

### Quizzes e revisões

Criar e corrigir quizzes exige a IA ativa; ver quizzes e fazer revisões não. Quizzes e perguntas de outra conta dão 404.

| Método | Rota                      | Descrição                                                                                                                                                                                                                                                                                                                                   |
| ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/quizzes`            | `{ documentId \| disciplineId, count? }` (3–10). O Gemini cria perguntas de escolha múltipla e de resposta curta a partir dos ficheiros originais (um documento, ou os 5 mais recentes da disciplina; sem ficheiro guardado, o texto); as incoerentes são descartadas. A resposta não traz as soluções. 422 `NO_STUDY_TEXT` sem documentos. |
| GET    | `/api/quizzes`            | Lista com a percentagem de acerto.                                                                                                                                                                                                                                                                                                          |
| GET    | `/api/quizzes/:id`        | O quiz; as soluções só depois de corrigido.                                                                                                                                                                                                                                                                                                 |
| POST   | `/api/quizzes/:id/answer` | `{ answers: [{ choice, text }] }`, uma por pergunta. Escolha múltipla corrigida pelo código; resposta curta pela IA (em branco é errada). Cria um cartão FSRS por pergunta com a primeira revisão. 409 `QUIZ_ALREADY_ANSWERED`.                                                                                                             |
| GET    | `/api/reviews`            | Perguntas devidas até ao fim do dia (o mesmo limite do planeador; até 50, as mais atrasadas primeiro), `dueCount` e `nextDue`.                                                                                                                                                                                                              |
| POST   | `/api/reviews/:id`        | `{ rating }` (1 errei, 2 difícil, 3 bem, 4 fácil): FSRS agenda a próxima; retenção 0,95 se houver avaliação da disciplina nos próximos 7 dias, senão 0,90. Duas revisões em simultâneo: a segunda dá 409 `CARD_ALREADY_REVIEWED`.                                                                                                           |
| DELETE | `/api/reviews/:id`        | Apaga a pergunta e o histórico dela.                                                                                                                                                                                                                                                                                                        |

### Finanças

Valores em cêntimos inteiros (EUR); `month` é `aaaa-mm` (por omissão, o mês atual em Lisboa). Dados de outra conta dão 404. Só as dicas pedem a IA ativa.

| Método | Rota                             | Descrição                                                                                                                                                                                                                            |
| ------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/finances/transactions`     | Movimentos do mês (`?month=`), com o nome da categoria.                                                                                                                                                                              |
| POST   | `/api/finances/transactions`     | `{ kind: EXPENSE \| INCOME, amountCents, occurredOn, category?, note? }`. A categoria (por nome e tipo) é criada à primeira vez.                                                                                                     |
| DELETE | `/api/finances/transactions/:id` | Apaga o movimento.                                                                                                                                                                                                                   |
| GET    | `/api/finances/categories`       | Categorias da conta (para sugerir ao escrever).                                                                                                                                                                                      |
| GET    | `/api/finances/summary`          | Totais do mês, por categoria, e os 6 meses até ele.                                                                                                                                                                                  |
| GET    | `/api/finances/goals`            | Objetivos de poupança.                                                                                                                                                                                                               |
| POST   | `/api/finances/goals`            | `{ name, targetCents, savedCents?, deadline? }`.                                                                                                                                                                                     |
| POST   | `/api/finances/goals/:id/add`    | `{ amountCents }`: soma ao poupado no servidor (dois separadores não se sobrepõem); 400 se passar do máximo.                                                                                                                         |
| DELETE | `/api/finances/goals/:id`        | Apaga o objetivo.                                                                                                                                                                                                                    |
| GET    | `/api/finances/insights/latest`  | Últimas dicas e os agregados em que se basearam (ou `null`).                                                                                                                                                                         |
| POST   | `/api/finances/insights`         | (IA ativa) Dicas de poupança a partir das médias por mês dos últimos 3 meses completos com movimentos: receitas, despesas, despesas por categoria, taxa de poupança e objetivos sem nome. 422 `NOT_ENOUGH_DATA` sem um mês completo. |

## Integrações

| Método | Caminho             | Descrição                                                                                                                               |
| ------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/integrations` | Estado do Moodle e do Outlook. Nesta versão os dois estão `NOT_CONFIGURED`, e a API nunca devolve `CONNECTED` sem uma verificação real. |

As rotas OAuth do Outlook e de sincronização do Moodle (spec §13) **não estão implementadas**. Dependem de credenciais da Microsoft e de autorização formal do IPVC (ver `docs/ARCHITECTURE.md`).

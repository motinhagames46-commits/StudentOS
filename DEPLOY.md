# Deploy — Render + Neon (custo 0 €)

Arquitetura (secção 8.1 da especificação): **um só serviço web** no Render serve a API em `/api` e o frontend, na mesma origem. A base de dados PostgreSQL fica no **Neon**, numa região da UE (RGPD).

## 1. Base de dados no Neon

1. Entra em <https://console.neon.tech> (podes usar a conta do GitHub).
2. **Create project**:
   - Nome: `studentos`
   - Postgres: 17
   - Região: **AWS Europe Central 1 (Frankfurt)**
3. Em **Connection string**, desliga **Connection pooling** e copia o URL. Tem o formato `postgresql://utilizador:palavra-passe@ep-...eu-central-1.aws.neon.tech/neondb?sslmode=require`.
   As migrações do Prisma precisam da ligação direta, por isso o pooling tem de estar desligado.

## 2. Repositório no GitHub

O Render faz deploy a partir do GitHub.

1. Cria um repositório **privado** vazio, por exemplo `studentos`, sem README e sem `.gitignore`.
2. Na pasta do projeto:

   ```bash
   git remote add origin https://github.com/<utilizador>/studentos.git
   git push -u origin main
   ```

## 3. Serviço no Render

1. Entra em <https://dashboard.render.com> com a conta do GitHub.
2. **New → Blueprint** e escolhe o repositório `studentos`. O Render lê o [`render.yaml`](render.yaml).
3. Quando pedir `DATABASE_URL`, cola a connection string do Neon.
4. **Apply**. O primeiro build demora 3 a 5 minutos.
   - Build: `npm ci --include=dev && npm run build`.
   - Arranque: o servidor aplica as migrações (`prisma migrate deploy`) e só depois começa a servir. O comando está no `render.yaml`; se o serviço tiver um **Start Command** escrito à mão no painel (Settings), copia-o de lá, para o servidor receber o SIGTERM e acabar os pedidos a meio em cada publicação.
5. A aplicação fica em `https://studentos-xxxx.onrender.com`. Confirma que `/api/health` responde `{"status":"ok"}` (só responde assim se a base de dados responder; sem ela dá 503).

Cada `git push` para `main` faz um novo deploy automaticamente.

## Notas

- **IA (opcional):** `GEMINI_API_KEY` (chave do Google AI Studio, só nas variáveis do Render) e `AI_ALLOWED_USER_IDS` (o id da tua conta; vários separados por vírgulas). O id vê-se no Neon (SQL Editor): `SELECT id FROM "User" WHERE email = 'o-teu-email';`. É o id e não o email porque o email nunca é verificado: quem registasse primeiro um email da lista ficava com a IA. A variável antiga `AI_ALLOWED_EMAILS` já não dá acesso (o servidor avisa no registo se ainda só existir ela). Sem a chave, a IA fica «Não configurada» e nada é enviado. Para oferecer a IA a outras pessoas no EEE, os termos do Gemini exigem um projeto com faturação. O modelo é fixo (`gemini-3.8-flash`); só se define `GEMINI_MODEL` para o trocar. Para ver quanto demora cada chamada à IA: Render → serviço → **Logs**, pesquisar `[ia]`.
- **Limites de pedidos:** os valores por defeito chegam para uma turma no mesmo Wi-Fi (2000 pedidos por IP a cada 15 minutos, 20 contas novas por IP por hora). Só se mudam com `RATE_LIMIT_PER_15_MIN` e `RATE_LIMIT_REGISTER_PER_HOUR` nas variáveis do Render, se for mesmo preciso.
- **Plano gratuito do Render:** o serviço adormece após cerca de 15 minutos sem pedidos, e o primeiro pedido seguinte pode demorar até 1 minuto. Para a defesa, abre a app uns minutos antes.
- **Cache e domínio:** os ficheiros `/assets/*` têm o hash no nome e ficam em cache no browser durante um ano, por isso as visitas seguintes só esperam pelo servidor. O `apps/web/index.html` tem o endereço publicado (`https://studentos-7axk.onrender.com`) nas etiquetas Open Graph (`og:url` e `og:image`, pré-visualização ao partilhar a ligação): se o domínio mudar, atualiza-as.
- **Dados de demonstração:** em produção não há seed. Cria uma conta na própria app. Se quiseres a conta demo, corre localmente `DATABASE_URL="<url do Neon>" npm run db:seed`. A palavra-passe da conta demo é pública (está no código), por isso não a uses com dados reais.
- **Segredos:** nunca faças commit do `apps/api/.env`. Em produção, os segredos ficam só nas variáveis de ambiente do Render.
- **Backup antes da defesa:** `pg_dump "<url do Neon>" > backup.sql`. O Neon também guarda histórico com _point-in-time restore_, mas no plano gratuito só das últimas horas: um erro descoberto no dia seguinte só se recupera com esta cópia.
- **Limites:** confirma os limites atuais dos planos gratuitos do Render e do Neon, porque mudam com frequência.

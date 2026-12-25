// Testes end-to-end (secção 14) contra o build de produção local.
// O `npm run test:e2e` faz o build; aqui só se arranca o servidor (`npm start`) com a base de dados de teste.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 4100);
// Conta com IA autorizada nesta execução: o acesso é por id, e o servidor arranca antes de a conta existir. O id
// (segundos desde 1970, sempre a subir entre execuções e dentro de um INT) é reservado na sequência pelo teste
// ai-consent antes do registo. A BD de teste não é limpa entre execuções; os workers herdam o valor.
const AI_USER_ID = (process.env.E2E_AI_USER_ID ??= String(Math.floor(Date.now() / 1000)));
const BASE_URL = `http://localhost:${PORT}`;
const HTTPS_PORT = PORT + 100;
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgresql://studentos:studentos@localhost:54329/studentos_test';

// No CI a base de dados é um serviço do GitHub Actions; localmente usa-se o `npm run db` (porta 54329).
const usesLocalDb = !process.env.E2E_DATABASE_URL;

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never', outputFolder: '../playwright-report' }]] : 'list',
  globalSetup: './global-setup.ts',
  use: {
    baseURL: BASE_URL,
    locale: 'pt-PT',
    timezoneId: 'Europe/Lisbon',
    // As animações ficam desligadas nos testes (o axe não mede cores a meio de um fade); confirm-dialog.spec
    // corre um teste com elas ligadas.
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /mobile\.spec\.ts/ },
    // Percursos críticos no motor do iPhone (WebKit), com toque e ecrã de telemóvel.
    {
      name: 'telemovel',
      use: { ...devices['iPhone 15'], baseURL: `https://localhost:${HTTPS_PORT}`, ignoreHTTPSErrors: true },
      testMatch: /(mobile|main-flow|onboarding|accessibility)\.spec\.ts/,
    },
  ],
  webServer: [
    ...(usesLocalDb
      ? [
          {
            // Reaproveita o PostgreSQL local se já estiver a correr.
            command: 'npm run db',
            cwd: '..',
            port: 54329,
            reuseExistingServer: true,
            timeout: 60_000,
          },
        ]
      : []),
    {
      command: 'npm start',
      cwd: '..',
      url: `${BASE_URL}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: 'production',
        PORT: String(PORT),
        DATABASE_URL,
        // Todos os testes vêm do mesmo IP: o limite geral de produção (2000/15 min) bloquearia a suite.
        // O limite de tentativas de palavra-passe mantém-se igual ao de produção.
        RATE_LIMIT_PER_15_MIN: '10000',
        RATE_LIMIT_REGISTER_PER_HOUR: '10000',
        AI_ALLOWED_USER_IDS: AI_USER_ID,
        // Sem chave nos E2E (mesmo que exista em apps/api/.env): nunca há pedidos reais à Google.
        GEMINI_API_KEY: '',
      },
    },
    {
      command: `node https-proxy.mjs ${HTTPS_PORT} ${PORT}`,
      port: HTTPS_PORT,
      reuseExistingServer: false,
    },
  ],
});

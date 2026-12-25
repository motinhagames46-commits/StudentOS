import { failInterruptedReadings } from './ai/readings.js';
import { app } from './app.js';
import { env } from './lib/env.js';
import { prisma } from './lib/prisma.js';

const server = app.listen(env.PORT, () => {
  console.log(`API StudentOS em http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
// A variável antiga deixou de dar acesso: sem aviso, a IA desligava-se em silêncio depois do deploy.
if (process.env.AI_ALLOWED_EMAILS && !process.env.AI_ALLOWED_USER_IDS) {
  console.warn(
    'AI_ALLOWED_EMAILS já não dá acesso à IA: define AI_ALLOWED_USER_IDS com o id da conta (ver DEPLOY.md).',
  );
}
failInterruptedReadings().catch((err: unknown) => console.error('Leituras interrompidas', err));
// Ligações lentas de propósito («slowloris») não ficam presas: cabeçalhos em 20 s, pedido completo em 180 s
// (chega para enviar um documento de 10 MB, 13 MB em base64, numa rede móvel fraca de 1 Mbit/s). O corpo grande
// dos documentos só é lido depois da sessão e dos limites de pedidos.
server.headersTimeout = 20_000;
server.requestTimeout = 180_000;

/** O Render mata o processo 30 s depois do SIGTERM: um pedido que não acabe até aqui (IA, envio lento) é cortado. */
const SHUTDOWN_TIMEOUT_MS = 20_000;

/**
 * Fecho gracioso. Em cada publicação, o Render passa os pedidos para a versão nova e manda SIGTERM à antiga: deixa de
 * aceitar ligações, acaba os pedidos a meio e fecha a base de dados. Uma leitura de documento a meio não espera
 * (leva minutos): fica como interrompida, com «Tentar de novo».
 */
async function shutdown() {
  console.log('SIGTERM: a acabar os pedidos a meio antes de sair');
  const closed = new Promise<void>((resolve) => server.close(() => resolve()));
  // Sem isto, uma ligação aberta (keep-alive) do proxy continuava a trazer pedidos e segurava o fecho.
  setInterval(() => server.closeIdleConnections(), 100);
  await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, SHUTDOWN_TIMEOUT_MS))]);
  await prisma.$disconnect();
  process.exit(0);
}
process.once('SIGTERM', () => {
  shutdown().catch((err: unknown) => {
    console.error('Fecho do servidor', err);
    process.exit(1);
  });
});

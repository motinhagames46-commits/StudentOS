// Limites de pedidos (secção 12.3). As inundações de rede (camadas 3/4) param na Cloudflare do Render antes de
// chegarem à app; aqui trata-se do abuso na aplicação: força bruta, criação de contas em massa, pedidos caros.
// As respostas 429 usam o formato de erro comum (spec §13.2).
// shortcut: contadores em memória de um só processo (o Render gratuito tem uma instância); com várias
// instâncias, usar um store partilhado (Render Key Value / Redis), senão cada uma conta à parte.
import { BlockList, isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const MINUTE = 60 * 1000;
const WINDOW_MS = 15 * MINUTE;

const tooManyRequests = (message: string) => (req: Request, res: Response) => {
  res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message, requestId: req.requestId } });
};

/**
 * Gamas publicadas pela Cloudflare (https://www.cloudflare.com/ips/, confirmadas a 2026-11-16). Só um pedido que
 * chega à app vindo de uma destas gamas traz um `CF-Connecting-IP` escrito pela Cloudflare; vindo de outro lado
 * (alguém a falar diretamente com a origem), o cabeçalho pode ser inventado. Se a Cloudflare mudar as gamas, o
 * pior caso é usar-se o IP da ligação (mais pessoas a partilhar o mesmo limite), nunca confiar num cabeçalho falso.
 */
const CLOUDFLARE_RANGES = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

const cloudflare = new BlockList();
for (const range of CLOUDFLARE_RANGES) {
  const [network, prefix] = range.split('/') as [string, string];
  cloudflare.addSubnet(network, Number(prefix), isIP(network) === 6 ? 'ipv6' : 'ipv4');
}

/** O endereço vem de uma gama da Cloudflare? (Aceita IPv4 mapeado em IPv6, como «::ffff:104.16.0.1».) */
export function isCloudflareIp(ip: string | undefined): boolean {
  if (!ip) return false;
  const plain = ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
  const family = isIP(plain);
  if (!family) return false;
  return cloudflare.check(plain, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * IP real do cliente. `req.ip` é o endereço de quem ligou ao proxy do Render (trust proxy 1). Só quando esse
 * endereço é da Cloudflare se usa o `CF-Connecting-IP`, que a Cloudflare escreve por cima do que o cliente envia;
 * de outra origem o cabeçalho é ignorado, porque qualquer pessoa o pode pôr. Sem cabeçalho (local, testes), fica
 * `req.ip`. IPv6 conta por sub-rede /56.
 */
export function clientIp(req: Request): string {
  const cf = req.get('cf-connecting-ip');
  const viaCloudflare = isCloudflareIp(req.ip) && cf !== undefined && isIP(cf) !== 0;
  return ipKeyGenerator(viaCloudflare ? cf : (req.ip ?? 'desconhecido'));
}

const base = { standardHeaders: 'draft-8', legacyHeaders: false, validate: { keyGeneratorIpFallback: false } } as const;

/** Teto por IP para toda a API: trava inundações de uma só origem, mas deixa caber uma turma no mesmo Wi-Fi. */
export const generalLimiter = (limit = 2000) =>
  rateLimit({
    ...base,
    windowMs: WINDOW_MS,
    limit,
    keyGenerator: clientIp,
    handler: tooManyRequests('Demasiados pedidos. Espera alguns minutos e tenta novamente.'),
  });

/** Por conta (depois do requireAuth): o uso normal de uma pessoa fica muito abaixo, mesmo com a turma no mesmo IP. */
export const accountLimiter = (limit = 600) =>
  rateLimit({
    ...base,
    windowMs: WINDOW_MS,
    limit,
    keyGenerator: (req) => `conta:${req.userId}`,
    handler: tooManyRequests('Demasiados pedidos desta conta. Espera alguns minutos e tenta novamente.'),
  });

/** Operações caras (gerar plano, importar, exportar), por conta. */
export const costlyLimiter = (limit = 30) =>
  rateLimit({
    ...base,
    windowMs: WINDOW_MS,
    limit,
    keyGenerator: (req) => `caro:${req.userId}`,
    handler: tooManyRequests('Fizeste muitas operações destas seguidas. Espera alguns minutos e tenta novamente.'),
  });

/** Criação de contas por IP, contando também as que correm bem (evita contas em massa a encher a base de dados). */
export const registerLimiter = (limit = 20) =>
  rateLimit({
    ...base,
    windowMs: 60 * MINUTE,
    limit,
    keyGenerator: clientIp,
    handler: tooManyRequests('Foram criadas demasiadas contas a partir desta rede. Tenta novamente daqui a uma hora.'),
  });

/** Tentativas falhadas em operações com palavra-passe ou códigos, por IP (vários alunos na mesma rede cabem). */
export const credentialLimiter = (limit = 50) =>
  rateLimit({
    ...base,
    windowMs: WINDOW_MS,
    limit,
    skipSuccessfulRequests: true,
    keyGenerator: clientIp,
    handler: tooManyRequests('Demasiadas tentativas. Tenta novamente daqui a 15 minutos.'),
  });

/**
 * Logins falhados por IP + email: trava a força bruta a uma conta sem que os erros de um colega bloqueiem os outros,
 * e sem permitir que alguém bloqueie a conta de outra pessoa a partir de outra rede.
 */
export const loginLimiter = (limit = 10) =>
  rateLimit({
    ...base,
    windowMs: WINDOW_MS,
    limit,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
      return `${clientIp(req)}|${typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : ''}`;
    },
    handler: tooManyRequests('Demasiadas tentativas com este email. Tenta novamente daqui a 15 minutos.'),
  });

interface EmailFailures {
  failures: number;
  lastFailureAt: number;
  /** Instante a partir do qual a próxima tentativa para este email é aceite. */
  nextAttemptAt: number;
}

/** Email normalizado do corpo do pedido de login, ou null. */
function loginEmail(req: Request): string | null {
  const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' && email.trim() ? email.trim().toLowerCase().slice(0, 254) : null;
}

/**
 * Logins falhados por email, de qualquer IP: trava a força bruta distribuída (muitos IPs contra uma conta) sem
 * bloquear a conta. As primeiras `freeFailures` falhas na janela não abrandam nada; a partir daí, só se aceita uma
 * tentativa para esse email a cada `baseDelayMs`, a dobrar a cada falha até `maxDelayMs`. Quem chega antes recebe
 * 429 com Retry-After (o pedido não fica preso no servidor). Um login certo ou `windowMs` sem falhas recomeçam a
 * contagem. Em memória, como os outros limites (volta a zero em cada deploy ou adormecimento).
 * shortcut: quem insistir de muitos IPs ainda atrasa o login do dono da conta; se acontecer, isentar os
 * dispositivos onde a conta já entrou (cookie próprio).
 */
export function loginSlowdown({
  freeFailures = 10,
  baseDelayMs = 1000,
  maxDelayMs = 5000,
  windowMs = WINDOW_MS,
  now = Date.now,
}: {
  freeFailures?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  windowMs?: number;
  now?: () => number;
} = {}) {
  const byEmail = new Map<string, EmailFailures>();

  function prune(at: number) {
    for (const [email, entry] of byEmail) if (at - entry.lastFailureAt > windowMs) byEmail.delete(email);
  }
  // A página de privacidade diz quanto tempo o email fica em memória: apaga-se mesmo sem outro login.
  setInterval(() => prune(now()), windowMs).unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const email = loginEmail(req);
    if (!email) return next();
    const at = now();
    if (byEmail.size > 10_000) prune(at);
    let entry = byEmail.get(email);
    if (entry && at - entry.lastFailureAt > windowMs) {
      byEmail.delete(email);
      entry = undefined;
    }
    if (entry && at < entry.nextAttemptAt) {
      res.setHeader('Retry-After', String(Math.ceil((entry.nextAttemptAt - at) / 1000)));
      tooManyRequests('Muitas tentativas falhadas com este email. Espera alguns segundos e tenta novamente.')(req, res);
      return;
    }
    // Reserva já a vez: pedidos em paralelo para o mesmo email não passam todos ao mesmo tempo.
    if (entry && entry.failures >= freeFailures) entry.nextAttemptAt = at + maxDelayMs;
    res.on('finish', () => {
      const current = byEmail.get(email);
      if (res.statusCode < 400) {
        byEmail.delete(email);
        return;
      }
      if (res.statusCode !== 401) {
        // Pedido inválido ou erro do servidor: não é uma palavra-passe errada; liberta a vez reservada.
        if (current) current.nextAttemptAt = Math.min(current.nextAttemptAt, now());
        return;
      }
      const finishedAt = now();
      const updated = current ?? { failures: 0, lastFailureAt: finishedAt, nextAttemptAt: finishedAt };
      updated.failures++;
      updated.lastFailureAt = finishedAt;
      const excess = updated.failures - freeFailures;
      updated.nextAttemptAt = excess >= 0 ? finishedAt + Math.min(baseDelayMs * 2 ** excess, maxDelayMs) : finishedAt;
      byEmail.set(email, updated);
    });
    next();
  };
}

/**
 * Limites do login, por esta ordem: um 429 do abrandamento não chega a contar como tentativa falhada de quem o
 * recebe. Ao contrário, o dono da conta, a insistir com a palavra-passe certa durante um ataque, ficava bloqueado.
 */
export const loginLimits = () => [loginSlowdown(), loginLimiter()];

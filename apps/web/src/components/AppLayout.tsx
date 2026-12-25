import {
  BookOpen,
  CalendarDays,
  SlidersHorizontal,
  FileUp,
  GraduationCap,
  House,
  Link2,
  LogOut,
  Wallet,
  MoreHorizontal,
  Moon,
  Sun,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { useAiAllowed } from '../hooks/queries';
import { useLogout, useMe } from '../hooks/useAuth';
import { preloadTabs } from '../lib/preloadTabs';
import { theme } from '../lib/theme';
import { AlertsBell } from './AlertsBell';
import { ErrorBoundary } from './ErrorBoundary';
import { IconButton, LoadingList } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Subpáginas que também acendem este separador. */
  also?: string[];
}

/** Os quatro separadores (conselho de 2026-11-02): cada um junta as suas subpáginas. */
const nav: NavItem[] = [
  { to: '/', label: 'Hoje', icon: House, also: ['/tarefas'] },
  { to: '/calendario', label: 'Calendário', icon: CalendarDays, also: ['/plano'] },
  { to: '/disciplinas', label: 'Disciplinas', icon: BookOpen },
  {
    to: '/estudar',
    label: 'Estudar',
    icon: GraduationCap,
    also: ['/sessoes', '/documentos', '/assistente', '/revisoes'],
  },
];

/** Sem IA, «Estudar» é só o modo foco: o separador vai direto para lá. */
function useNav(): NavItem[] {
  const ai = useAiAllowed();
  return ai ? nav : nav.map((i) => (i.to === '/estudar' ? { ...i, to: '/sessoes' } : i));
}

/** Definições e ferramentas; as Finanças só nas contas com acesso à IA. */
function useSecondary(): NavItem[] {
  const secondary: NavItem[] = [
    { to: '/preferencias', label: 'Preferências de estudo', icon: SlidersHorizontal },
    { to: '/importar', label: 'Importar horário', icon: FileUp },
    { to: '/integracoes', label: 'Integrações', icon: Link2 },
    { to: '/conta', label: 'Conta', icon: UserRound },
  ];
  return useAiAllowed() ? [{ to: '/financas', label: 'Finanças', icon: Wallet }, ...secondary] : secondary;
}

/** «page» na própria página; «true» nas subpáginas (o separador é a secção atual). */
function ariaCurrent(item: NavItem, path: string) {
  return path === item.to ? 'page' : isActive(item, path) ? 'true' : undefined;
}

/** O separador está ativo na própria página e nas subpáginas dele. */
function isActive(item: NavItem, path: string): boolean {
  return [item.to, ...(item.also ?? [])].some((p) =>
    p === '/' ? path === '/' : path === p || path.startsWith(`${p}/`),
  );
}

function Logo() {
  return (
    <span className="flex items-center gap-2 text-lg font-bold tracking-tight text-stone-900">
      <img src="/favicon.svg" alt="" className="size-7" />
      StudentOS
    </span>
  );
}

function Avatar({ name, className }: { name: string; className: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${className}`}
    >
      {initials}
    </span>
  );
}

export function AppLayout() {
  const { data } = useMe();
  const logout = useLogout();
  const main = useNav();
  const secondary = useSecondary();
  const path = useLocation().pathname;
  useEffect(() => preloadTabs(), []);

  return (
    <div className="min-h-dvh md:flex">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2"
      >
        Saltar para o conteúdo
      </a>

      {/* Barra lateral clara — desktop */}
      <aside className="hidden w-[244px] shrink-0 flex-col border-r border-panel-border bg-white md:sticky md:top-0 md:flex md:h-dvh">
        <div className="flex h-16 items-center px-6">
          <Logo />
        </div>
        <nav aria-label="Navegação principal" className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
          {main.map((item) => (
            <SidebarLink key={item.to} item={item} />
          ))}
          <p className="px-3 pt-6 pb-2 text-xs font-medium text-stone-500">Definições</p>
          {secondary.map((item) => (
            <SidebarLink key={item.to} item={item} />
          ))}
        </nav>
        <div className="px-3 pb-4">
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] text-stone-700 hover:bg-stone-100"
          >
            <LogOut aria-hidden="true" className="size-5 text-stone-500" />
            Terminar sessão
          </button>
        </div>
      </aside>

      {/* Barra superior de vidro — mobile */}
      <header className="glass sticky top-0 z-20 flex items-center justify-between border-b px-4 py-2.5 md:hidden">
        <Logo />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <AlertsBell align="right" />
          <button
            type="button"
            onClick={() => logout.mutate()}
            aria-label="Terminar sessão"
            className="inline-flex size-9 items-center justify-center rounded-full text-stone-600 hover:bg-stone-900/5"
          >
            <LogOut aria-hidden="true" className="size-4" />
          </button>
        </div>
      </header>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra superior de vidro — desktop */}
        <header className="glass sticky top-0 z-20 hidden h-16 items-center justify-end gap-3 border-b px-6 md:flex">
          <ThemeToggle />
          <AlertsBell align="right" />
          <span className="flex items-center gap-2.5">
            <Avatar name={data?.user.name ?? ''} className="size-9 bg-accent text-xs text-white" />
            <span className="leading-tight">
              <span className="block text-sm font-semibold text-stone-900">{data?.user.name}</span>
              <span className="block text-xs text-stone-600">{data?.activeSemester?.label}</span>
            </span>
          </span>
        </header>
        <main
          id="conteudo"
          className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-[calc(7rem+env(safe-area-inset-bottom))] md:px-8 md:pt-8 md:pb-10"
        >
          <ErrorBoundary resetKey={path}>
            <Suspense fallback={<LoadingList rows={4} />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <MobileNav />
    </div>
  );
}

function ThemeToggle() {
  const dark = useSyncExternalStore(theme.subscribe, theme.isDark);
  return (
    <IconButton label="Modo noite" aria-pressed={dark} onClick={theme.toggle}>
      {dark ? <Sun aria-hidden="true" className="size-4" /> : <Moon aria-hidden="true" className="size-4" />}
    </IconButton>
  );
}

function SidebarLink({ item }: { item: NavItem }) {
  const path = useLocation().pathname;
  const active = isActive(item, path);
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      aria-current={ariaCurrent(item, path)}
      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition-colors ${
        active ? 'bg-stone-100 font-semibold text-stone-900' : 'text-stone-700 hover:bg-stone-100'
      }`}
    >
      <Icon aria-hidden="true" className={`size-5 ${active ? 'text-accent' : 'text-stone-500'}`} />
      {item.label}
    </Link>
  );
}

/** Barra inferior no telemóvel: os quatro separadores e um menu "Mais" com as definições. */
function MobileNav() {
  const main = useNav();
  const more = useSecondary();
  const [open, setOpen] = useState(false);
  const path = useLocation().pathname;
  const moreActive = more.some((i) => isActive(i, path));

  const menu = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    // O menu está antes da barra no documento: sem mover o foco, o Tab saltava-o.
    menu.current?.querySelector('a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const tab = 'flex flex-col items-center gap-0.5 rounded-[22px] py-1.5 text-[11px] font-medium transition-colors';
  return (
    <>
      {open && (
        <div className="fixed inset-0 z-20 bg-black/25 md:hidden" onClick={() => setOpen(false)}>
          <nav
            ref={menu}
            id="menu-mais"
            aria-label="Mais secções"
            className="glass absolute inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] rounded-3xl border p-2 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {more.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                aria-current={ariaCurrent(item, path)}
                className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm ${isActive(item, path) ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-stone-800'}`}
              >
                <item.icon aria-hidden="true" className="size-5" />
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      )}
      {/* Barra de separadores flutuante, de vidro (como no iOS) */}
      <nav
        aria-label="Navegação principal"
        className="glass fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 grid grid-cols-5 gap-1 rounded-[28px] border p-1.5 shadow-[0_8px_32px_rgb(0_0_0/0.12)] md:hidden"
      >
        {main.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            aria-current={ariaCurrent(item, path)}
            className={`${tab} ${isActive(item, path) ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-stone-700'}`}
          >
            <item.icon aria-hidden="true" className="size-5" />
            {item.label}
          </Link>
        ))}
        <button
          ref={button}
          type="button"
          aria-expanded={open}
          aria-controls="menu-mais"
          onClick={() => setOpen((o) => !o)}
          className={`${tab} ${open || moreActive ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-stone-700'}`}
        >
          <MoreHorizontal aria-hidden="true" className="size-5" />
          Mais
        </button>
      </nav>
    </>
  );
}

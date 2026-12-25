import { DEFAULT_TIMEZONE, zonedDayKey } from '@studentos/shared';
import { CalendarArrowDown, CalendarCheck, CalendarDays, FileUp, Plus, Repeat, Rows3 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { BlockForm } from '../components/BlockForm';
import { CalendarView } from '../components/CalendarView';
import { WeekView } from '../components/WeekView';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, FormError, PageHeader } from '../components/ui';
import { useDeleteBlock, useRestoreOccurrence, useSkipOccurrence, useUpdateBlock } from '../hooks/queries';
import { downloadFile, errorMessage } from '../lib/api';
import { blockKindLabels, formatDate, formatTime, originLabels } from '../lib/format';
import type { BlockOccurrence, CalendarData } from '../lib/types';

/** Calendário: vista semanal (aulas, eventos, prazos) e mensal (spec §7.5). */
export function CalendarPage() {
  const [view, setView] = useState<'week' | 'month'>('week');
  const [adding, setAdding] = useState<'block' | 'commitment' | null>(null);
  const [selected, setSelected] = useState<BlockOccurrence | null>(null);

  function handleSelect(id: string, data: CalendarData | undefined) {
    setSelected(data?.blocks.find((b) => b.id === id) ?? null);
  }

  return (
    <>
      <PageHeader
        title="Calendário"
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/plano"
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
            >
              <CalendarCheck aria-hidden="true" className="size-4" />
              Plano de estudo
            </Link>
            <Link
              to="/importar"
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
            >
              <FileUp aria-hidden="true" className="size-4" />
              Importar horário
            </Link>
            {!adding && (
              <>
                <Button variant="secondary" onClick={() => setAdding('commitment')}>
                  <Repeat aria-hidden="true" className="size-4" />
                  Compromisso fixo
                </Button>
                <Button onClick={() => setAdding('block')}>
                  <Plus aria-hidden="true" className="size-4" />
                  Aula ou evento
                </Button>
              </>
            )}
          </div>
        }
      />

      {adding && (
        <Card title={adding === 'commitment' ? 'Novo compromisso fixo' : 'Nova aula ou evento'} className="mb-4">
          {adding === 'commitment' && (
            <p className="mb-3 text-sm text-stone-600">
              Trabalho, treinos, explicações… Repete-se todas as semanas e o plano de estudo nunca marca nada por cima.
            </p>
          )}
          <BlockForm key={adding} commitment={adding === 'commitment'} onDone={() => setAdding(null)} />
        </Card>
      )}

      <Card>
        {view === 'week' ? (
          <WeekView
            onSelect={handleSelect}
            selectedId={selected?.id ?? null}
            header={<ViewToggle view={view} onChange={setView} />}
          />
        ) : (
          <div className="space-y-3">
            <div className="flex justify-end">
              <ViewToggle view={view} onChange={setView} />
            </div>
            <CalendarView />
            <p className="text-xs text-stone-500">
              A vista mensal mostra prazos e avaliações; as aulas aparecem na vista semanal.
            </p>
          </div>
        )}
      </Card>

      {selected && view === 'week' && <BlockDetails occurrence={selected} onClose={() => setSelected(null)} />}

      <ExportCalendarCard />
    </>
  );
}

/** Exportação .ics do plano (GET /api/me/calendar.ics): ficheiro descarregado com a sessão, sem link público. */
function ExportCalendarCard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function exportCalendar() {
    setBusy(true);
    setError(null);
    try {
      await downloadFile('/me/calendar.ics', `studentos-calendario-${zonedDayKey(new Date(), DEFAULT_TIMEZONE)}.ics`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Levar o plano para outro calendário" className="mt-4">
      <div className="space-y-3 text-sm text-stone-600">
        <p>
          Descarrega um ficheiro .ics com as sessões de estudo planeadas, as avaliações e os prazos das tarefas por
          fazer, de hoje em diante, para importares no Google Calendar, no Calendário da Apple ou no Outlook. Cada
          evento traz um lembrete. É uma cópia deste momento: o que mudares depois no StudentOS não aparece sozinho no
          outro calendário.
        </p>
        <p>
          O ficheiro é gerado agora e não fica guardado no StudentOS; o serviço onde o importares passa a ter uma cópia.
          Vê a{' '}
          <Link to="/privacidade" className="font-medium text-accent underline">
            página de privacidade
          </Link>
          .
        </p>
        <Button variant="secondary" onClick={exportCalendar} loading={busy}>
          <CalendarArrowDown aria-hidden="true" className="size-4" />
          Exportar para o meu calendário
        </Button>
        <FormError message={error} />
      </div>
    </Card>
  );
}

function ViewToggle({ view, onChange }: { view: 'week' | 'month'; onChange: (v: 'week' | 'month') => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Vista"
      className="mr-1 inline-flex rounded-lg border border-stone-200 bg-white p-0.5"
    >
      {(
        [
          ['week', 'Semana', Rows3],
          ['month', 'Mês', CalendarDays],
        ] as const
      ).map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={view === value}
          onClick={() => onChange(value)}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
            view === value ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-50'
          }`}
        >
          <Icon aria-hidden="true" className="size-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
}

function BlockDetails({ occurrence: o, onClose }: { occurrence: BlockOccurrence; onClose: () => void }) {
  const update = useUpdateBlock();
  const remove = useDeleteBlock();
  const skip = useSkipOccurrence();
  const restore = useRestoreOccurrence();
  const confirm = useConfirm();
  const toast = useToast();
  const panel = useRef<HTMLDivElement>(null);

  // Os detalhes abrem por baixo do calendário: num telemóvel ficavam fora do ecrã, como se o toque não fizesse nada.
  useEffect(() => panel.current?.focus(), [o.id]);

  function handleSkip() {
    const occurrence = { id: o.blockId, occurrenceStart: o.start };
    skip.mutate(occurrence, {
      onSuccess: () => {
        onClose();
        toast({
          message: `«${o.title}» cancelada só em ${formatDate(o.start)}.`,
          action: { label: 'Desfazer', onClick: () => restore.mutate(occurrence) },
        });
      },
    });
  }

  async function handleRemove() {
    const ok = await confirm(
      o.recurring
        ? {
            title: `Eliminar a série «${o.title}»?`,
            message: 'Desaparece de todas as semanas. Para tirar só este dia, usa «Cancelar só esta».',
            confirmLabel: 'Eliminar série',
          }
        : { title: `Eliminar «${o.title}»?`, confirmLabel: 'Eliminar' },
    );
    if (ok) remove.mutate(o.blockId, { onSuccess: onClose });
  }
  const error = update.error ?? remove.error ?? skip.error;

  return (
    <div ref={panel} tabIndex={-1} role="group" aria-label={o.title} className="mt-4 outline-none">
      <Card
        title={o.title}
        action={
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
        }
      >
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <Badge>{blockKindLabels[o.kind]}</Badge>
            {o.recurring && <Badge tone="accent">Série recorrente</Badge>}
            {!o.isBusy && <Badge>Não bloqueia estudo</Badge>}
            {o.conflict && <Badge tone="red">Em conflito com outro evento</Badge>}
          </div>
          <p className="text-stone-700">
            {formatDate(o.start)}, {formatTime(o.start)}–{formatTime(o.end)}
            {o.location && ` · ${o.location}`}
            {o.discipline && ` · ${o.discipline.code}`}
          </p>
          <p className="text-xs text-stone-500">
            Origem: {originLabels[o.origin]}
            {o.sourceLabel && ` («${o.sourceLabel}»)`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={update.isPending}
              onClick={() => update.mutate({ id: o.blockId, isBusy: !o.isBusy }, { onSuccess: onClose })}
            >
              {o.isBusy ? 'Não bloquear estudo' : 'Marcar como ocupado'}
            </Button>
            {o.recurring && (
              <Button variant="secondary" loading={skip.isPending} onClick={handleSkip}>
                Cancelar só esta
              </Button>
            )}
            <Button variant="danger" loading={remove.isPending} onClick={() => void handleRemove()}>
              {o.recurring ? 'Eliminar série' : 'Eliminar'}
            </Button>
          </div>
          <FormError message={error ? errorMessage(error) : null} />
        </div>
      </Card>
    </div>
  );
}

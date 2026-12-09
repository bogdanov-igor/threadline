import type { Trace, TraceStep, ViewRecord } from '@threadline/core/search';
import type { FailureLook } from '@threadline/core/flow';
import { ArrowLeftRight, ChevronRight, Clock, LogIn, MessageSquareText, SquareFunction, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { PathTitle } from '@/components/path/PathTitle.tsx';
import { Card } from '@/components/ui/card.tsx';
import { noAnswerKey } from '@/lib/error-text.ts';
import { formatDuration, shortDuration, upperFirst } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { systemLabel } from '@/lib/systems.ts';
import { methodName, stepCatalog, stepIsError, stepLook, stepVerdict, systemName, type StepCatalog, type StepVerdict } from '@/features/catalog/names.ts';
import { briefMethod, briefSystem } from '@/features/view/brief.ts';
import { useView } from '@/features/view/context.tsx';
import { titleText } from './record-title.ts';
import { timelineRows, type TimelineRow } from './story.ts';
import { axisTicks, exchangeHost, formatTick, operationOf, percent } from './trace-model.ts';

// Название шага — две пятых ширины, шкала — три пятых: при любой ширине у полос больше места.
const COLS = 'grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)]';

const ICONS: Record<TraceStep['kind'], LucideIcon> = {
  incoming: LogIn,
  call: SquareFunction,
  exchange: ArrowLeftRight,
  log: MessageSquareText,
};

const rowSelector = (row: TimelineRow) => (row.kind === 'step' ? `[data-step="${CSS.escape(row.step.id)}"]` : `[data-fold="${CSS.escape(row.key)}"]`);

/**
 * Полосы шагов на общей шкале: начало — смещение от первой записи, длина — длительность.
 * Прошедшие шаги подряд свёрнуты в одну строку «4 шага прошли · 0,8 с»: на виду шаг, который решил исход. Раскрытое живёт, пока открыта шкала.
 */
export function TraceTimeline({
  trace,
  byId,
  selected,
  decisive = null,
  onSelect,
  onOpen,
  className,
}: {
  trace: Trace;
  byId: ReadonlyMap<string, ViewRecord>;
  selected: string | null;
  /** Шаг, который решил исход: не сворачивается. */
  decisive?: string | null;
  onSelect: (id: string) => void;
  /** Enter на шаге: перейти к подробностям. */
  onOpen: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLOListElement>(null);
  const steps = trace.steps;
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const folded = useMemo(() => timelineRows(steps, byId, decisive, opened), [steps, byId, decisive, opened]);
  // Выбранный шаг внутри свёрнутой строки (со схемы, клавишами J и K): строка раскрывается и так остаётся.
  const inside = selected ? folded.find((r) => r.kind === 'fold' && r.steps.some((x) => x.id === selected)) : undefined;
  const auto = inside?.kind === 'fold' ? inside : null;
  const rows = useMemo(() => (auto ? timelineRows(steps, byId, decisive, new Set([...opened, ...auto.steps.map((x) => x.id)])) : folded), [auto, folded, steps, byId, decisive, opened]);
  useEffect(() => {
    if (auto) setOpened((prev) => new Set([...prev, ...auto.steps.map((x) => x.id)]));
  }, [auto]);
  const index = rows.findIndex((r) => r.kind === 'step' && r.step.id === selected);
  const focusable = index >= 0 ? index : 0;

  const focusRow = (row: TimelineRow | undefined) => {
    if (row) listRef.current?.querySelector<HTMLElement>(rowSelector(row))?.focus();
  };
  const move = (to: number) => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, to))];
    if (!row) return;
    if (row.kind === 'step') onSelect(row.step.id);
    focusRow(row);
  };
  /** Раскрыть строку: фокус на её первый шаг. С клавиатуры шаг и выбирается, как при переходе стрелкой. */
  const expand = (key: string, choose: boolean) => {
    const fold = rows.find((r) => r.kind === 'fold' && r.key === key);
    if (fold?.kind !== 'fold') return;
    flushSync(() => setOpened((prev) => new Set([...prev, ...fold.steps.map((x) => x.id)])));
    const step = fold.steps[0];
    if (!step) return;
    if (choose) onSelect(step.id);
    listRef.current?.querySelector<HTMLElement>(`[data-step="${CSS.escape(step.id)}"]`)?.focus({ preventScroll: true });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // Где фокус: на шаге или на свёрнутой строке. Без фокуса в списке — от выбранного шага.
    const on = (e.target as Element).closest<HTMLElement>('[role=option]');
    const at = on ? rows.findIndex((r) => (r.kind === 'step' ? r.step.id === on.dataset.step : r.key === on.dataset.fold)) : index;
    const row = rows[at];
    const open = () => (row?.kind === 'fold' ? expand(row.key, true) : onOpen());
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(at + 1),
      ArrowUp: () => move(at < 0 ? 0 : at - 1),
      Home: () => move(0),
      End: () => move(rows.length - 1),
      Enter: open,
      ' ': open,
    };
    const f = keys[e.key];
    if (!f) return;
    e.preventDefault();
    f();
  };

  const ticks = axisTicks(trace.totalMs);

  return (
    <Card className={cn('relative min-w-0 overflow-hidden', className)} data-testid="trace-timeline">
      <div className={cn(COLS, 'sticky top-0 z-10 rounded-t-[var(--radius-card)] border-b border-border bg-card text-[12px] text-muted-foreground')} aria-hidden>
        <div className="px-3 py-2">{t('trace.timeline.step')}</div>
        {/* Промежуточные деления прячутся, когда шкала узкая и подписи сошлись бы вплотную. */}
        <div className="@container relative mx-3 h-8" data-testid="trace-axis">
          {ticks.map((ms, i) => (
            <span
              key={i}
              className={cn(
                'tabular absolute top-1/2 -translate-y-1/2 whitespace-nowrap',
                i === 0 ? '' : i === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2',
                i % 2 === 1 && 'hidden @min-[22rem]:inline',
                i === 2 && 'hidden @min-[11rem]:inline',
              )}
              style={{ left: `${(i / (ticks.length - 1)) * 100}%` }}
              data-tick={i}
            >
              {formatTick(ms, trace.totalMs)}
            </span>
          ))}
        </div>
      </div>
      <ol ref={listRef} role="listbox" aria-label={t('trace.timeline.label')} onKeyDown={onKeyDown} className="py-1">
        {rows.map((row, i) =>
          row.kind === 'fold' ? (
            <FoldRow key={`fold-${row.key}`} row={row} trace={trace} tabIndex={i === focusable ? 0 : -1} onExpand={() => expand(row.key, false)} />
          ) : (
            <StepRow
              key={row.step.id}
              step={row.step}
              trace={trace}
              record={byId.get(row.step.recordIds[0] ?? '')}
              host={row.step.kind === 'exchange' ? exchangeHost(row.step, byId) : null}
              catalog={stepCatalog(row.step, byId)}
              look={stepLook(row.step, trace, byId)}
              selected={row.step.id === selected}
              tabIndex={i === focusable ? 0 : -1}
              onSelect={() => onSelect(row.step.id)}
            />
          ),
        )}
      </ol>
    </Card>
  );
}

/** Свёрнутые прошедшие шаги: сколько и за какое время, на шкале — их общий отрезок. Нажатие и Enter раскрывают. */
function FoldRow({ row, trace, tabIndex, onExpand }: { row: Extract<TimelineRow, { kind: 'fold' }>; trace: Trace; tabIndex: number; onExpand: () => void }) {
  const { t } = useTranslation();
  const p0 = percent(row.startMs, trace.totalMs);
  const p1 = percent(row.endMs, trace.totalMs);
  return (
    <li
      role="option"
      aria-selected={false}
      tabIndex={tabIndex}
      data-fold={row.key}
      data-count={row.steps.length}
      onClick={onExpand}
      // relative: подпись для чтения с экрана стоит абсолютно и без него вылезала бы из прокрутки шкалы, удлиняя страницу.
      className={cn(COLS, 'relative cursor-pointer outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset')}
    >
      <div className="flex h-8 min-w-0 items-center gap-1.5 pr-2" style={{ paddingLeft: 12 + row.depth * 14 }}>
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground" data-testid="step-fold">
          {t('trace.fold.passed', { count: row.steps.length, duration: shortDuration(row.endMs - row.startMs) })}
          <span className="sr-only">. {t('trace.fold.show')}</span>
        </span>
      </div>
      <div className="relative mx-3 h-8 bg-[linear-gradient(to_right,var(--color-border)_1px,transparent_1px)] bg-[length:25%_100%] shadow-[inset_-1px_0_0_var(--color-border)]">
        <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-[3px] bg-success/35" style={{ left: `${p0}%`, width: `max(${p1 - p0}%, 3px)` }} aria-hidden />
      </div>
    </li>
  );
}

function StepRow({
  step: s,
  trace,
  record,
  host,
  catalog,
  look,
  selected,
  tabIndex,
  onSelect,
}: {
  step: TraceStep;
  trace: Trace;
  record: ViewRecord | undefined;
  host: string | null;
  /** Разметка справочника: имя системы и метода, итог по правилу. */
  catalog: StepCatalog | null;
  /** Вид неудачи по итогу страницы: красный — только решающий шаг. */
  look: FailureLook | null;
  selected: boolean;
  tabIndex: number;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const brief = useView().mode === 'brief';
  const Icon = ICONS[s.kind];
  const op = operationOf(s, trace);
  const isError = stepIsError(s, catalog);
  // Название красное у решающего сбоя, жёлтое у отказа; другая неудача и повтор отмечены только значком и полосой.
  const tone = look === 'danger' ? 'text-danger' : look === 'decline' ? 'text-warning' : 'text-foreground';
  // Имена справочника вместо хоста и пути; без справочника — как раньше.
  const sysName = systemName(catalog) ?? (brief ? briefSystem(s.system) : s.system ? systemLabel(s.system) : '—');
  const method = methodName(catalog);
  // «Кратко»: хоста, метода и адреса нет ни в строке, ни в подсказке.
  // У Бизнеса заголовка записи нет: путь шаблоном из адреса записи.
  // У обмена с одной системой пути нет: второй части подписи тоже нет.
  const briefPath = brief ? (method ?? briefMethod({ uri: s.kind === 'exchange' ? s.title : s.title || record?.http?.uri })) : null;
  const exchangeTail = op ? sysName : (briefPath ?? method ?? <PathTitle title={s.title} />);
  return (
    <li
      role="option"
      aria-selected={selected}
      tabIndex={tabIndex}
      data-step={s.id}
      data-kind={s.kind}
      data-error={isError || undefined}
      data-look={look ?? undefined}
      data-no-response={s.noResponse || undefined}
      onClick={onSelect}
      className={cn(
        COLS,
        'cursor-pointer outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        selected && 'bg-accent shadow-[inset_3px_0_0_var(--color-primary)] hover:bg-accent',
      )}
    >
      <div className="flex h-8 min-w-0 items-center gap-1.5 pr-2" style={{ paddingLeft: 12 + s.depth * 14 }}>
        <Icon className={cn('size-3.5 shrink-0', ICON_TONE[look ?? 'none'])} role="img" aria-label={look ? `${t(`trace.kind.${s.kind}`)}, ${t(LOOK_WORD[look])}` : t(`trace.kind.${s.kind}`)} />
        {/* Одна строка при любой ширине: обмен — операцией или системой, за ней приглушённо система или путь. */}
        {s.kind === 'exchange' ? (
          <span className="min-w-0 flex-1 truncate text-[13px]" title={(brief ? [op, sysName, op ? null : briefPath] : [op, method, systemName(catalog), host, s.title]).filter(Boolean).join(' · ')} data-testid="step-row-title">
            <span className={cn('font-medium', tone)}>{op ?? sysName}</span>
            {exchangeTail && (
              <span className="text-muted-foreground">
                {' · '}
                {exchangeTail}
              </span>
            )}
          </span>
        ) : s.kind === 'incoming' ? (
          briefPath || method ? (
            <span className={cn('min-w-0 flex-1 truncate text-[13px] font-medium', tone)} title={briefPath ?? `${method} · ${s.title}`} data-testid="step-row-title">
              {briefPath ?? method}
            </span>
          ) : (
            <PathTitle title={s.title} className={cn('min-w-0 flex-1 truncate text-[13px] font-medium', tone)} data-testid="step-row-title" />
          )
        ) : (
          <span className={cn('min-w-0 flex-1 truncate text-[13px]', tone, s.kind === 'call' && 'font-medium')} title={titleText(s)} data-testid="step-row-title">
            {titleText(s) || upperFirst(t(`trace.kind.${s.kind}`))}
          </span>
        )}
      </div>
      <div className="relative mx-3 h-8 bg-[linear-gradient(to_right,var(--color-border)_1px,transparent_1px)] bg-[length:25%_100%] shadow-[inset_-1px_0_0_var(--color-border)]">
        <Bar step={s} trace={trace} orphan={s.kind === 'exchange' && record?.kind === 'response'} verdict={stepVerdict(s, catalog)} look={look} />
      </div>
    </li>
  );
}

const ICON_TONE: Record<FailureLook | 'none', string> = {
  danger: 'text-danger',
  decline: 'text-warning',
  minor: 'text-warning',
  retry: 'text-muted-foreground',
  none: 'text-muted-foreground',
};
/** Слово неудачи для диктора: цвет значка без него ничего не говорит. */
const LOOK_WORD = {
  danger: 'flow.outcome.error',
  decline: 'flow.outcome.decline',
  minor: 'flow.outcome.error',
  retry: 'flow.outcome.retry',
} as const;
/** Полоса неудачи: красная — решающий сбой, жёлтая — отказ, бледно-жёлтая — другая неудача, серая — повтор. */
const BAR_FILL: Record<FailureLook, string> = {
  danger: 'bg-danger',
  decline: 'bg-warning-fill',
  minor: 'bg-warning-fill/55',
  retry: 'bg-muted-foreground/45',
};

const hatch = (color: string): CSSProperties => ({
  backgroundImage: `repeating-linear-gradient(135deg, ${color} 0 2px, transparent 2px 6px)`,
});

function Bar({ step: s, trace, orphan, verdict, look }: { step: TraceStep; trace: Trace; orphan: boolean; verdict: StepVerdict | null; look: FailureLook | null }) {
  const { t } = useTranslation();
  const p0 = percent(s.startMs, trace.totalMs);
  const p1 = percent(s.endMs, trace.totalMs);

  if (s.kind === 'log') {
    return (
      <span
        className={cn('absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card', look ? BAR_FILL[look] : 'bg-muted-foreground/60')}
        style={{ left: `${p0}%` }}
        data-testid="step-bar"
      />
    );
  }

  let fill = 'bg-muted-foreground/70';
  let style: CSSProperties = {};
  let solid = true;
  if (s.kind === 'incoming') {
    fill = 'bg-primary/15 ring-1 ring-inset ring-primary/45';
    solid = false;
  } else if (s.kind === 'call') fill = 'bg-primary/75';
  else if (s.noResponse) {
    // Без ответа: штриховка красная только у решающего шага, у повтора и других неудач — серая.
    const loud = !s.pending && (look === 'danger' || look === null);
    const color = loud ? 'var(--color-danger)' : 'var(--color-muted-foreground)';
    fill = cn('border border-dashed bg-card', loud ? 'border-danger/60' : 'border-muted-foreground/60');
    style = hatch(color);
    solid = false;
  } else if (look) fill = BAR_FILL[look];
  else if (verdict === 'error' || (verdict === null && s.isError)) fill = 'bg-danger';
  // Справочник: «в обработке» — нейтрально с часами, «успех» — зелёный, «не ошибка» — нейтрально.
  else if (verdict === 'pending' || verdict === 'ignored') fill = 'bg-muted-foreground/50';
  else if (verdict === 'success' || (s.status !== null && s.status >= 200 && s.status < 300)) fill = 'bg-success';

  const base = s.noResponse
    ? t(noAnswerKey(s))
    : orphan
      ? t('trace.noSend')
      : s.durationMs !== null
        ? formatDuration(s.durationMs)
        : null;
  // Повтор подписан словом: серая полоса сама не говорит, что попытка упала.
  const label = look === 'retry' ? [t('flow.outcome.retry'), base].filter(Boolean).join(' · ') : base;

  // Подпись — справа от полосы, если есть место; иначе слева; полоса почти во всю шкалу — внутри неё.
  let labelStyle: CSSProperties;
  let inside = false;
  if (p1 <= 72) labelStyle = { left: `calc(${p1}% + 6px)` };
  else if (p0 >= 28) labelStyle = { right: `calc(${100 - p0}% + 6px)` };
  else {
    inside = true;
    labelStyle = s.noResponse ? { left: `calc(${p0}% + 6px)` } : { right: `calc(${100 - p1}% + 6px)` };
  }

  return (
    <>
      <span
        className={cn('absolute top-1/2 h-2.5 -translate-y-1/2 rounded-[3px]', fill, inside && solid && 'h-4', inside && !solid && s.kind === 'incoming' && 'h-4')}
        style={{ ...style, left: `${p0}%`, width: `max(${p1 - p0}%, 3px)` }}
        data-testid="step-bar"
      />
      {label && (
        <span
          className={cn(
            'tabular absolute top-1/2 -translate-y-1/2 text-[11.5px] leading-4 whitespace-nowrap',
            !inside && 'text-muted-foreground',
            inside && solid && 'font-medium text-primary-foreground',
            inside && s.kind === 'incoming' && 'font-medium text-primary',
            inside && s.noResponse && 'rounded-[4px] bg-card px-1 text-foreground',
          )}
          style={labelStyle}
          data-testid="step-label"
        >
          {verdict === 'pending' && <Clock className="mr-0.5 inline size-3 align-[-2px]" aria-hidden />}
          {label}
        </span>
      )}
    </>
  );
}

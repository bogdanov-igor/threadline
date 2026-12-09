import { catalogOf, markupFailure } from '@threadline/core/flow';
import { withoutHtmlShown, type ViewRecord } from '@threadline/core/search';
import { ArrowDown, ArrowUp, ChevronRight, ExternalLink } from 'lucide-react';
import { memo, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Arrow } from '@/components/ui/arrow.tsx';
import { ParamChips, PathTitle, titleParams } from '@/components/path/PathTitle.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Chip, type ChipTone } from '@/components/ui/chip.tsx';
import { Tooltip } from '@/components/ui/tooltip.tsx';
import { useView } from '@/features/view/context.tsx';
import { formatDuration, formatOffset, timeParts } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { TeapotSlot } from '@/features/extras/slot.tsx';
import { hasHit } from '@/lib/hits.ts';
import { recordBlocks, visibleBlocks, type Block } from './blocks.ts';
import { PanelStepContext, recordLabel } from './code-window.ts';
import { CodeView } from './CodeView.tsx';
import { HitsContext, RevealContext, withRevealed } from './overlay.ts';
import { recordTitle } from './record-title.ts';

const DANGER_LEVELS = new Set(['ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY']);

function levelTone(level: string): ChipTone {
  const l = level.toUpperCase();
  if (DANGER_LEVELS.has(l)) return 'danger';
  if (l === 'WARNING') return 'warning';
  return 'neutral';
}

// У этих записей сообщение служебное («http request sending»): заголовок уже говорит, что это.
const KNOWN_KINDS = new Set<ViewRecord['kind']>(['incoming', 'call', 'send', 'response']);

// Столбцы строки записи. Ширины — по самому длинному значению в обоих языках при шрифте интерфейса (замер в e2e/layout.spec.ts):
// время строки «23:59:59,999», смещение «+23 ч 59 м» и «+23 h 59 m», вид записи «не разобрана».
const TIME_COL = 'w-[92px]';
const OFFSET_COL = 'w-[80px]';
const KIND_COL = 'w-24';

/** Список записей одной рамкой: строки через разделитель, без карточки на каждую. */
export const RECORD_LIST = 'overflow-clip rounded-[var(--radius-card)] border border-border bg-card shadow-[var(--shadow-card)] divide-y divide-border';

export interface RecordItemProps {
  record: ViewRecord;
  timeZone: string;
  /** request — запись запроса со смещением; lines — строка «Всех записей» со временем и ссылкой на запрос. */
  mode: 'request' | 'lines';
  expanded: boolean;
  /** Получает id записи: список передаёт одну функцию на все записи, и запись не перерисовывается из-за нового замыкания. */
  onToggle: (id: string) => void;
  highlighted?: boolean;
  onJump?: (id: string) => void;
  requestLink?: { to: string; state?: unknown } | null;
  /** Цель «К первому»: если совпадение только в сырой записи, её блок раскрывается. */
  hitTarget?: boolean;
}

// Запись перерисовывается, только когда изменились её свойства: опрос поиска и раскрытие соседней записи её не трогают.
// Свойства — только стабильные значения: функции из useCallback, ссылка «К запросу» из кэша списка.
export const RecordItem = memo(function RecordItem({ record: r, timeZone, mode, expanded, onToggle, highlighted = false, onJump, requestLink, hitTarget = false }: RecordItemProps) {
  const { t } = useTranslation();
  const { mode: viewMode } = useView();
  const brief = viewMode === 'brief';
  const http = r.http;
  const bodyId = `record-body-${r.id}`;
  const showLevel = r.level && r.level.toUpperCase() !== 'INFO';
  const when = timeParts(r.timeMs, timeZone);
  const title = useMemo(() => recordTitle(r), [r]);
  const status = title.status ?? http?.status ?? null;
  // Страница HTML в сообщении сюда не идёт: на её месте заголовок, как в причине ошибки.
  const message = useMemo(() => withoutHtmlShown(r.message), [r.message]);
  const note = KNOWN_KINDS.has(r.kind) || title.http || message === r.title ? null : message;
  // Строка доступа шлюза ([GIN] … | 200 | … | GET "/path") разобрана в метод, путь и статус: это уже не просто текст.
  const access = r.kind === 'text' && title.gateway && title.http !== null;
  // Цвет задаёт правило итога и отметки «не ошибка» и «отказ», а не только общий признак записи. Отказ — жёлтый.
  const failure = markupFailure(catalogOf(r), r.isError);
  const isError = failure !== null;
  const declined = failure === 'decline';

  return (
    <li
      id={`record-${r.id}`}
      data-record-id={r.id}
      data-kind={r.kind}
      data-ts={r.tsNs}
      data-time={r.timeMs}
      data-error={isError || undefined}
      className={cn(
        'hover-reveal-group scroll-mt-32',
        isError && (declined ? 'shadow-[inset_3px_0_0_var(--color-warning-fill)]' : 'shadow-[inset_3px_0_0_var(--color-danger)]'),
        highlighted && 'bg-accent/60',
      )}
    >
      <div className="flex h-9 min-w-0 items-center">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => onToggle(r.id)}
          className="flex h-full min-w-0 flex-1 items-center gap-2.5 pr-2 pl-3 text-left outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')} aria-hidden />
          {mode === 'request' ? (
            <Tooltip content={`${when.date} ${when.time}`}>
              {/* Ширина — под самое длинное смещение, «+23 ч 59 м» и «+10 m 01 s»: время не переносится и столбец не скачет. */}
              <span className={cn(OFFSET_COL, 'tabular shrink-0 text-[13px] whitespace-nowrap text-muted-foreground')} data-testid="record-offset">
                {formatOffset(r.offsetMs ?? 0)}
              </span>
            </Tooltip>
          ) : (
            <span className={cn(TIME_COL, 'tabular shrink-0 text-[13px] whitespace-nowrap text-foreground')} title={`${when.date} ${when.time}`} data-testid="record-time">
              {when.time}
            </span>
          )}
          {/* Вид записи — столбцом одной ширины у всех видов: заголовки начинаются с одного края. */}
          <span className={cn(KIND_COL, 'flex shrink-0')} data-testid="record-kind">
            <Chip tone={r.kind === 'raw' ? 'warning' : r.kind === 'incoming' ? 'accent' : 'neutral'} className="h-5 max-w-full px-1.5 text-[11.5px]" title={access ? t('record.accessHint') : undefined}>
              <span className="min-w-0 truncate">{access ? t('record.access') : t(`record.kind.${r.kind}`)}</span>
            </Chip>
          </span>
          {/* Одна строка: что не поместилось, уходит на скрытую вторую; параметры пути — последними. */}
          <span className="flex h-6 min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-4 overflow-hidden">
            {showLevel && (
              <Chip tone={levelTone(r.level!)} className="h-5 px-1.5 text-[11.5px]">
                {r.level}
              </Chip>
            )}
            <Title record={r} title={title} status={status} isError={isError} declined={declined} brief={brief} />
            {title.gateway && <span className="shrink-0 text-[12px] text-muted-foreground">{t('trace.scheme.gateway')}</span>}
            {r.kind === 'response' && http?.durationMs != null && (
              <Tooltip content={t('record.exchange')}>
                <span className="tabular shrink-0 text-[13px] text-muted-foreground">{formatDuration(http.durationMs)}</span>
              </Tooltip>
            )}
            {http?.noResponse && (
              <Chip tone={http.pending ? 'neutral' : 'danger'} className="h-5 px-1.5 text-[11.5px]">
                {http.pending ? t('record.pending') : t('record.noResponse')}
              </Chip>
            )}
            {r.match === 'inexact' && (
              <Tooltip content={t('requests.inexactHint')}>
                <Chip tone="warning" className="h-5 px-1.5 text-[11.5px]">
                  {t('requests.inexact')}
                </Chip>
              </Tooltip>
            )}
            {!brief && title.http && <ParamChips params={titleParams(title.http)} static copy={false} className="flex-nowrap" />}
          </span>
          {note && (
            <span className="hidden max-w-[40%] min-w-0 shrink truncate text-[12.5px] text-muted-foreground sm:block" title={note}>
              {note}
            </span>
          )}
          {/* Компонент в «Всех записях» — своим столбцом: у строк всех видов с одного края. */}
          {mode === 'lines' && (
            <span className="hidden w-[7.5rem] shrink-0 truncate text-[12.5px] text-muted-foreground sm:block" title={r.component ?? undefined} data-testid="record-component">
              {r.component}
            </span>
          )}
        </button>
        {(http?.pairId && onJump) || requestLink || mode === 'lines' ? (
          // Действия строки — по наведению или фокусу; на сенсорных экранах видны всегда.
          <div className="hover-reveal flex shrink-0 items-center gap-0.5 pr-1.5">
            {http?.pairId && onJump && (
              <Button type="button" variant="ghost" size="sm" className="h-7 text-primary" onClick={() => onJump(http.pairId!)}>
                {r.kind === 'send' ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />}
                {r.kind === 'send' ? t('record.toResponse') : t('record.toSend')}
              </Button>
            )}
            {requestLink ? (
              <Button asChild variant="ghost" size="sm" className="h-7 text-primary">
                <Link to={requestLink.to} state={requestLink.state} replace={false}>
                  <ExternalLink aria-hidden />
                  {t('record.openRequest')}
                </Link>
              </Button>
            ) : (
              // Строка без запроса (строка шлюза без correlation_id) держит место кнопки: столбцы слева не сдвигаются.
              mode === 'lines' && (
                <Button asChild variant="ghost" size="sm" className="invisible h-7">
                  <span aria-hidden data-testid="record-link-space">
                    <ExternalLink />
                    {t('record.openRequest')}
                  </span>
                </Button>
              )
            )}
          </div>
        ) : null}
      </div>
      <div id={bodyId} hidden={!expanded}>
        {expanded && <RecordBody record={r} hitTarget={hitTarget} />}
      </div>
    </li>
  );
});

/** Заголовок записи: «processor · POST /soap/issuing → 200», путь шаблоном; не HTTP — текст как есть. */
function Title({ record: r, title, status, isError, declined = false, brief }: { record: ViewRecord; title: ReturnType<typeof recordTitle>; status: number | null; isError: boolean; declined?: boolean; brief: boolean }) {
  const cls = cn('max-w-full min-w-0 truncate text-[13.5px] leading-6', isError ? (declined ? 'text-warning' : 'text-danger') : 'text-foreground');
  if (!title.http) {
    return (
      <span className={cn(cls, r.kind === 'call' && 'font-medium')} title={title.text} data-testid="record-title">
        {title.text}
      </span>
    );
  }
  // В «Кратко» система и название или шаблон пути; метода, хоста и статуса нет ни в тексте, ни в подсказке.
  if (brief) {
    const text = recordLabel(r, true);
    return (
      <span className={cn(cls, 'font-medium')} title={text} data-testid="record-title">
        {text}
      </span>
    );
  }
  // Статус ответа — в заголовке; красный, только если запись с ошибкой.
  return (
    <span className={cn(cls, 'font-medium')} title={title.host ? `${title.host} · ${r.title}` : r.title} data-testid="record-title">
      {title.system && (
        <>
          {title.system}
          <span className="font-normal text-muted-foreground"> · </span>
        </>
      )}
      <PathTitle title={title.http} />
      {status !== null && <span className="tabular font-normal"><Arrow />{status}</span>}
      {status === 418 && <TeapotSlot />}
    </span>
  );
}

function RecordBody({ record, hitTarget }: { record: ViewRecord; hitTarget: boolean }) {
  const { t, i18n } = useTranslation();
  const { mode, view, setMode, locked } = useView();
  const overlay = useContext(RevealContext);
  const forms = useContext(HitsContext);
  // Строка логов панели шага: большое окно закрепляется за этим шагом.
  const panelStep = useContext(PanelStepContext);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- заголовки блоков на языке интерфейса
  const blocks = useMemo(() => visibleBlocks(recordBlocks(withRevealed(record, overlay)), view, mode), [record, overlay, view, mode, i18n.language]);
  const onlyRaw = useMemo(() => {
    if (!hitTarget || !forms) return false;
    const shows = (b: Block) => hasHit(b.text, forms) || (b.raw !== null && hasHit(b.raw, forms)) || (b.nested?.items.some((n) => hasHit(n.text, forms)) ?? false);
    return !blocks.some((b) => b.name !== 'raw' && shows(b));
  }, [hitTarget, forms, blocks]);
  // Запись раскрыта в режиме, где ни один её блок не виден: не пустота, а куда идти.
  if (blocks.length === 0) {
    if (locked) return null;
    return (
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 border-t border-border bg-muted/30 px-3 py-2 text-[13px] text-muted-foreground sm:pl-10" data-testid="record-hidden">
        {t('view.recordHidden')}
        <Button type="button" variant="ghost" size="sm" className="h-7 text-primary" onClick={() => setMode('full')}>
          {t('view.toFull')}
        </Button>
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t border-border bg-muted/30 px-3 py-3 sm:pl-10">
      {blocks.map((b) => (
        <CodeView key={b.name} name={b.name} title={b.title} text={b.text} lang={b.lang} raw={b.raw} empty={b.empty} defaultOpen={b.open} nested={b.nested} rough={b.rough} masked={b.masked} forceOpen={onlyRaw && b.name === 'raw'} target={{ step: panelStep, tab: null, name: b.name, nth: 0, record: record.id, nested: null }} />
      ))}
    </div>
  );
}

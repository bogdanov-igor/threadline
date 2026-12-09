// Страница среды до первого поиска: призыв локального режима, что делать, примеры этой среды, по каким значениям можно искать.
import { EXAMPLE_LIMITS, exampleLabelText, timeZoneOffsetLabel, type SearchExample } from '@threadline/core';
import { DEFAULT_PRESET, detectTerm, type TermKind } from '@threadline/core/search';
import { ArrowRight, ChartColumn, Clock, CornerDownLeft, CreditCard, Fingerprint, Hash, History, KeyRound, Phone, ReceiptText, SquareAsterisk, Type, UserRound, Waypoints, type LucideIcon } from 'lucide-react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { CONTENT_COLUMN } from '@/components/shell/Page.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Art } from '@/features/art/slot.tsx';
import { LocalStorageCallout } from '@/features/local/slot.tsx';
import { selectionEnvs, summaryPath, type Selection } from '@/lib/selection.ts';
import { cn } from '@/lib/utils.ts';
import { useKindLabel } from './TermsField.tsx';
import type { SearchController } from './useSearchController.ts';

/** Виды значений. literal — имя поля в логах, его видно кодом; остальное — описание словами. */
const KINDS = [
  { key: 'userId', literal: true, icon: UserRound },
  { key: 'cardId', literal: true, icon: CreditCard },
  { key: 'cardToken', literal: false, icon: KeyRound },
  { key: 'pan', literal: false, icon: SquareAsterisk },
  { key: 'correlationId', literal: true, icon: Waypoints },
  { key: 'operationId', literal: false, icon: ReceiptText },
] as const;

const ICONS: Record<TermKind, LucideIcon> = { uuid: Fingerprint, pan: CreditCard, number: Hash, 'pan-mask': CreditCard, phone: Phone, text: Type };

// Колонки по числу примеров: ряды ровные, без одной карточки в последнем ряду. Карточка не уже 220px: UUID помещается в две строки.
// Пять примеров от 768 до 1279px — сетка из шести долей: три карточки сверху, две шире снизу; шире 1280 все пять в ряд.
// При нечётном числе в двух колонках (от 640 до 767px) последняя карточка занимает обе (lastWide).
const COLUMNS: Record<number, string> = {
  1: 'sm:grid-cols-2 md:grid-cols-3',
  2: 'sm:grid-cols-2 md:grid-cols-3',
  3: 'sm:grid-cols-2 md:grid-cols-3',
  4: 'sm:grid-cols-2 xl:grid-cols-4',
  5: 'sm:grid-cols-2 md:grid-cols-6 xl:grid-cols-5',
  6: 'sm:grid-cols-2 md:grid-cols-3',
};

/** Доля карточки в сетке из шести: у пяти примеров первые три по две доли, последние две по три. */
const span = (i: number, count: number) => (count === 5 ? cn(i < 3 ? 'md:col-span-2' : 'md:col-span-3', 'xl:col-span-1') : undefined);

/** Примеры всех сред набора без повторов и не больше, чем у одной среды: у нескольких сред одинаковые примеры показываются один раз. */
export function examplesOf(selection: Pick<Selection, 'env' | 'envs'>): SearchExample[] {
  const seen = new Set<string>();
  const out: SearchExample[] = [];
  for (const e of selectionEnvs(selection)) {
    for (const x of e.examples ?? []) {
      const key = JSON.stringify([x.values, x.period ?? null]);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(x);
      if (out.length === EXAMPLE_LIMITS.examples) return out;
    }
  }
  return out;
}

/** Последняя карточка на всю ширину двух колонок: иначе при нечётном числе она стоит одна с пустой половиной ряда. */
const lastWide = (i: number, count: number) => count > 1 && count % 2 === 1 && i === count - 1;

/** Значение с местами переноса после дефисов: UUID переносится между группами, а не посреди группы. */
function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=-)/);
  return parts.map((p, i) => (
    <Fragment key={i}>
      {p}
      {i < parts.length - 1 && <wbr />}
    </Fragment>
  ));
}

/** Что видно на карточке: номер карты маской, остальное как написано в примере. */
export function exampleFace(x: SearchExample): { kind: TermKind; text: string } {
  const parts = x.values.map((v) => {
    const t = detectTerm(v);
    if ('error' in t) return { kind: 'text' as TermKind, text: v.trim() };
    return { kind: t.kind, text: t.kind === 'pan' || t.kind === 'number' ? t.display : v.trim() };
  });
  return { kind: parts[0]?.kind ?? 'text', text: parts.map((p) => p.text).join(' · ') };
}

export function StartPage({ c }: { c: SearchController }) {
  const { project } = c.selection;
  const examples = examplesOf(c.selection);
  // Несколько сред: поиск недоступен, только если не настроена ни одна, как у строки поиска. Тогда над страницей предупреждение,
  // а призыв «вставьте в строку поиска» ему противоречил бы: остаются примеры, недоступные для щелчка, и справка.
  const unavailable = selectionEnvs(c.selection).every((e) => e.notConfigured);
  // Сводка — у одной среды без стендов.
  const summary = !c.selection.envs && c.selection.env.kind !== 'pr-stands' ? summaryPath(project.id, c.selection.env.id) : null;
  // Колонка страниц с содержанием (components/shell/Page.tsx): строка поиска над ней во всю ширину, поле страницы даёт она.
  return (
    <div className={cn(CONTENT_COLUMN, 'flex flex-col gap-10 pt-2 pb-10 lg:gap-12 lg:pt-4')} data-testid="start-page">
      {/* Первым: демо-проект с выдуманными записями — это нужно знать до щелчка по примеру. */}
      <LocalStorageCallout />
      {!unavailable && <Intro summary={summary} />}
      {examples.length > 0 && <Examples c={c} examples={examples} disabled={unavailable || c.starting} />}
      <SearchKinds timeZone={project.timezone} retentionDays={project.retentionDays} />
    </div>
  );
}

/** Заголовок и рисунок пути запроса одним блоком: текст слева, рисунок рядом с ним, а не у дальнего края окна. Сводка — второе действие. */
function Intro({ summary }: { summary: string | null }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="start-title" className="relative overflow-hidden rounded-[20px] border border-border bg-sub" data-testid="start-intro">
      <div className="grid items-center gap-x-12 gap-y-6 px-6 py-8 sm:px-10 sm:py-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:py-12 xl:gap-x-16 xl:px-12">
        <div className="flex min-w-0 flex-col items-start">
          <h2 id="start-title" className="max-w-[22ch] text-[26px] leading-[34px] font-semibold tracking-[-0.022em] text-balance text-heading lg:text-[30px] lg:leading-[38px]">
            {t('search.start.title')}
          </h2>
          <p className="mt-3 max-w-[62ch] text-[15px] leading-6 text-pretty text-foreground-2 lg:text-[16px] lg:leading-[26px]">{t('search.start.text')}</p>
          {summary && (
            <div className="mt-6 flex flex-wrap items-center gap-x-3.5 gap-y-2">
              <Button asChild variant="secondary" className="group h-9 gap-2 px-3.5 text-[13.5px]">
                <Link to={summary} data-testid="start-summary">
                  <ChartColumn className="text-primary" aria-hidden />
                  {t('search.start.summary')}
                  <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </Button>
              <span className="text-[13px] leading-5 text-muted-foreground">{t('search.start.summaryHint')}</span>
            </div>
          )}
        </div>
        {/* Путь запроса рисунком: от 1024px справа от текста, уже — места нет, текст важнее. Кольца узлов закрашены цветом подложки. */}
        <Art name="hero" className="hidden aspect-[520/160] w-[clamp(340px,33vw,500px)] [--background:var(--bg-sub)] lg:block" />
      </div>
    </section>
  );
}

/** Заголовок раздела стартовой страницы: название и пояснение одной строкой, на узком окне пояснение под названием. */
function SectionTitle({ id, title, hint }: { id: string; title: string; hint: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 id={id} className="text-[17px] leading-6 font-semibold tracking-[-0.01em] text-heading">
        {title}
      </h3>
      <p className="max-w-[720px] text-[13.5px] leading-5 text-pretty text-muted-foreground">{hint}</p>
    </div>
  );
}

function Examples({ c, examples, disabled }: { c: SearchController; examples: SearchExample[]; disabled: boolean }) {
  const { t, i18n } = useTranslation();
  const kindLabel = useKindLabel();
  return (
    <section aria-labelledby="start-examples" className="flex flex-col gap-4" data-testid="search-examples-try">
      <SectionTitle id="start-examples" title={t('search.start.examples')} hint={t('search.start.examplesHint')} />
      <ul className={cn('grid grid-cols-1 gap-3', COLUMNS[examples.length] ?? COLUMNS[6])}>
        {examples.map((x, i) => {
          const face = exampleFace(x);
          const Icon = ICONS[face.kind];
          return (
            <li key={i} className={cn('min-w-0', span(i, examples.length), lastWide(i, examples.length) && 'sm:max-md:col-span-2')}>
              <button
                type="button"
                data-testid="search-example"
                disabled={disabled}
                onClick={() => {
                  void c.run({ terms: x.values, period: { preset: x.period ?? DEFAULT_PRESET } });
                  // Карточка уходит вместе со стартовой страницей: фокус — в поле, где теперь значения примера.
                  requestAnimationFrame(() => c.inputRef.current?.focus());
                }}
                className="group flex h-full w-full min-w-0 flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-card p-4 text-left transition-[background-color,border-color,box-shadow] hover:border-accent-line hover:bg-accent/45 hover:shadow-[0_1px_2px_rgb(0_39_100/0.06)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45"
              >
                <span className="flex w-full min-w-0 items-center gap-2 text-[12px] leading-4 text-muted-foreground">
                  <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-accent text-primary">
                    <Icon className="size-4" />
                  </span>
                  {/* У UUID вида нет: слово «UUID» повторяло бы иконку, что это за значение, говорит подпись. */}
                  {face.kind !== 'uuid' && <span className="truncate">{kindLabel(face.kind, face.text)}</span>}
                  <span className="ml-auto shrink-0 rounded-full bg-sub px-2 py-0.5 tabular-nums shadow-[inset_0_0_0_1px_var(--color-border)]">{t(`period.preset.${x.period ?? DEFAULT_PRESET}`)}</span>
                </span>
                {/* Подпись в две строки и у короткой: значения карточек одного ряда стоят на одной линии. */}
                <span className="line-clamp-2 min-h-10 text-[14px] leading-5 font-semibold text-heading">{exampleLabelText(x.label, i18n.language)}</span>
                <span className="mt-auto flex w-full min-w-0 items-end gap-2 border-t border-border pt-3">
                  {/* Значение целиком: его могут захотеть скопировать. UUID переносится между группами, по символам — только группа длиннее карточки.
                      Высота в две строки и у короткого: линии над значениями карточек одного ряда на одной высоте. */}
                  <span className="line-clamp-2 min-h-8 min-w-0 font-mono text-[12px] leading-4 [overflow-wrap:anywhere] text-foreground-2">
                    <Breakable text={face.text} />
                  </span>
                  <ArrowRight aria-hidden className="ml-auto size-4 shrink-0 -translate-x-1 text-primary opacity-0 transition-[opacity,translate] group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** По каким значениям можно искать: карточки со значком, имя поля кодом, ниже правила строки поиска, хранения и пояса. */
function SearchKinds({ timeZone, retentionDays }: { timeZone: string; retentionDays: number }) {
  const { t } = useTranslation();
  const facts = [
    { icon: CornerDownLeft, text: t('search.examples.facts.values') },
    { icon: History, text: t('search.examples.facts.retention', { count: retentionDays }) },
    { icon: Clock, text: t('search.examples.facts.zone', { zone: `${timeZone}, ${timeZoneOffsetLabel(timeZone)}` }) },
  ];
  return (
    <section aria-labelledby="search-examples" className="flex flex-col gap-4" data-testid="search-examples">
      <SectionTitle id="search-examples" title={t('search.examples.title')} hint={t('search.examples.text')} />
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {KINDS.map(({ key, literal, icon: Icon }) => (
          <div key={key} className="relative min-w-0 rounded-[var(--radius-card)] border border-border bg-card py-4 pr-4 pl-[60px]">
            <dt className="flex min-h-7 items-center">
              <span aria-hidden className="absolute top-4 left-4 flex size-7 items-center justify-center rounded-[8px] bg-sub text-foreground-2 shadow-[inset_0_0_0_1px_var(--color-border)]">
                <Icon className="size-4" />
              </span>
              {literal ? (
                <code className="inline-flex h-6 items-center rounded-[var(--radius-chip)] bg-sub px-2 font-mono text-[12.5px] font-medium text-heading shadow-[inset_0_0_0_1px_var(--color-border)]">{t(`search.examples.${key}.name`)}</code>
              ) : (
                <span className="text-[14px] leading-5 font-semibold text-heading">{t(`search.examples.${key}.name`)}</span>
              )}
            </dt>
            <dd className="mt-1 text-[13px] leading-5 text-muted-foreground">{t(`search.examples.${key}.text`)}</dd>
          </div>
        ))}
      </dl>
      <ul className="flex flex-wrap gap-x-7 gap-y-2 border-t border-border pt-4 text-[12.5px] leading-[18px] text-muted-foreground" data-testid="search-facts">
        {facts.map(({ icon: Icon, text }) => (
          <li key={text} className="flex min-w-0 items-center gap-2">
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}

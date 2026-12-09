// Свёрнутые области тела в блоке кода: кнопки свёртки у строк, отметка «{… 12 полей}», «Развернуть всё» и «Свернуть всё».
// Свёртка меняет только показ: совпадения, строка причины и копирование считаются по всему тексту.
import type { TFunction } from 'i18next';
import { ChevronRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useMemo, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button.tsx';
import { byLines, numberedLineClass, renderPieces, type Piece } from '@/components/ui/code-parts.tsx';
import { Tooltip } from '@/components/ui/tooltip.tsx';
import type { HighlightLang } from '@/lib/highlight.ts';
import type { Hits } from '@/lib/hits.ts';
import { cn } from '@/lib/utils.ts';
import { collapsedStarts, foldRegions, hidesAny, linesOf, type FoldBase, type FoldRegion } from './folding.ts';

const NO_OVERRIDES: ReadonlyMap<number, boolean> = new Map();

export interface CodeFold {
  regions: readonly FoldRegion[];
  /** Начала свёрнутых областей. */
  collapsed: ReadonlySet<number>;
  /** Строки с совпадениями по порядку: свёрнутая область с ними отмечена. */
  hitLines: readonly number[];
  /** Есть что сворачивать, кроме корня. */
  canFold: boolean;
  set: (start: number, folded: boolean) => void;
  toggle: (start: number) => void;
  expandAll: () => void;
  collapseAll: () => void;
  /** Раскрыть свёрнутые вручную области с совпадениями: переход к следующему совпадению. */
  showHits: () => void;
}

const lineCount = (text: string) => {
  let n = 1;
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) n++;
  return n;
};

/**
 * Что свёрнуто в тексте блока. Другой текст — выбор заново; новый поиск снимает выбор по областям, чтобы найденное раскрылось,
 * а «Развернуть всё» и «Свернуть всё» остаются.
 */
export function useFold(view: string, lang: HighlightLang, enabled: boolean, hits: Hits | null, reasonAt: number | null): CodeFold {
  const regions = useMemo(() => (enabled ? foldRegions(view, lang) : []), [enabled, view, lang]);
  const total = useMemo(() => (regions.length > 0 ? lineCount(view) : 0), [regions, view]);
  const hitLines = useMemo(() => (hits && regions.length > 0 ? linesOf(view, hits.ranges.map((r) => r[0])) : []), [hits, regions, view]);
  const keepOpen = useMemo(() => (reasonAt === null ? hitLines : [...hitLines, reasonAt].sort((a, b) => a - b)), [hitLines, reasonAt]);
  const [state, setState] = useState<{ view: string; hits: Hits | null; base: FoldBase; overrides: ReadonlyMap<number, boolean> }>({ view, hits, base: 'auto', overrides: NO_OVERRIDES });
  const base = state.view === view ? state.base : 'auto';
  const overrides = state.view === view && state.hits === hits ? state.overrides : NO_OVERRIDES;
  const collapsed = useMemo(() => collapsedStarts(regions, total, base, overrides, keepOpen), [regions, total, base, overrides, keepOpen]);
  const set = (start: number, folded: boolean) => setState({ view, hits, base, overrides: new Map(overrides).set(start, folded) });
  return {
    regions,
    collapsed,
    hitLines,
    canFold: regions.some((r) => r.level > 0),
    set,
    toggle: (start) => set(start, !collapsed.has(start)),
    expandAll: () => setState({ view, hits, base: 'open', overrides: NO_OVERRIDES }),
    collapseAll: () => setState({ view, hits, base: 'closed', overrides: NO_OVERRIDES }),
    showHits: () => {
      const left = [...overrides].filter(([start, folded]) => {
        const r = regions.find((x) => x.start === start);
        return !(folded && r && hidesAny(r, hitLines));
      });
      if (left.length !== overrides.size) setState({ view, hits, base, overrides: new Map(left) });
    },
  };
}

/** Что внутри области словами: поля у объекта, элементы у массива и тега. */
const foldWhat = (r: FoldRegion, t: TFunction) => t(r.kind === 'object' ? 'code.fold.fields' : 'code.fold.items', { count: r.count });

/** Закрывающая строка рядом с отметкой: без отступа слева. */
function trimStart(line: readonly Piece[]): Piece[] {
  const out = [...line];
  while (out.length > 0) {
    const text = out[0]!.text.replace(/^\s+/, '');
    if (text) {
      out[0] = { ...out[0]!, text };
      break;
    }
    out.shift();
  }
  return out;
}

/**
 * Строки с номерами и свёрткой. Номер у строки свой: после свёрнутой области счёт идёт с пропуском, как в редакторе.
 * Кнопка у строки — для мыши и клавиатуры, отметка «… 12 полей» — для мыши: в выделение и копию она не попадает.
 */
export function renderFolded(pieces: readonly Piece[], reasonAt: number | null, fold: Pick<CodeFold, 'regions' | 'collapsed' | 'hitLines'>, t: TFunction): ReactNode[] {
  const lines = byLines(pieces);
  const byStart = new Map(fold.regions.map((r) => [r.start, r]));
  const out: ReactNode[] = [];
  let first = true;
  for (let i = 0; i < lines.length; i++) {
    const region = byStart.get(i);
    const folded = region !== undefined && fold.collapsed.has(i);
    const last = region && folded ? (region.close ?? region.end) : i;
    const what = region ? foldWhat(region, t) : '';
    out.push(
      <span key={i} data-n={i + 1} data-reason={i === reasonAt || undefined} className={cn(numberedLineClass(i === reasonAt), region && 'relative')}>
        {region && (
          <button
            type="button"
            data-fold={i}
            tabIndex={first ? 0 : -1}
            aria-expanded={!folded}
            aria-label={t(folded ? 'code.fold.expand' : 'code.fold.collapse', { what })}
            className="absolute top-0 left-[30px] inline-flex h-[1lh] w-3.5 items-center justify-center rounded-[3px] indent-0 text-[var(--sx-p)] hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ChevronRight className={cn('size-3 transition-transform', !folded && 'rotate-90')} aria-hidden />
          </button>
        )}
        {lines[i]!.length === 0 ? <br /> : renderPieces(lines[i]!)}
        {region && folded && (
          <>
            <span
              data-fold={i}
              aria-hidden
              data-testid="fold-marker"
              className={cn('mx-0.5 cursor-pointer rounded-[4px] bg-muted px-1 text-muted-foreground select-none hover:bg-accent hover:text-foreground', hidesAny(region, fold.hitLines) && 'search-hit')}
            >
              … {what}
            </span>
            {region.close !== null && renderPieces(trimStart(lines[region.close]!))}
          </>
        )}
        {last < lines.length - 1 && <span hidden>{'\n'}</span>}
      </span>,
    );
    if (region) first = false;
    i = last;
  }
  return out;
}

/** Нажатия по свёртке в области кода: щелчок по кнопке и отметке, стрелки между кнопками, одна кнопка в порядке Tab. */
export function foldHandlers(fold: CodeFold) {
  const buttons = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('button[data-fold]')];
  return {
    onClick: (e: MouseEvent<HTMLElement>) => {
      const el = (e.target as Element).closest<HTMLElement>('[data-fold]');
      if (el && e.currentTarget.contains(el)) fold.toggle(Number(el.dataset.fold));
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const el = e.target as HTMLElement;
      if (!el.matches('button[data-fold]')) return;
      const all = buttons(e.currentTarget);
      const i = all.indexOf(el);
      const start = Number(el.dataset.fold);
      const folded = el.getAttribute('aria-expanded') === 'false';
      let to: HTMLElement | undefined;
      if (e.key === 'ArrowDown') to = all[i + 1];
      else if (e.key === 'ArrowUp') to = all[i - 1];
      else if (e.key === 'Home') to = all[0];
      else if (e.key === 'End') to = all[all.length - 1];
      else if (e.key === 'ArrowRight') {
        if (folded) fold.set(start, false);
        else to = all[i + 1];
      } else if (e.key === 'ArrowLeft') {
        if (!folded) fold.set(start, true);
        else {
          // К кнопке области, в которой стоит эта.
          const parent = fold.regions.filter((r) => r.start < start && r.end >= start).at(-1);
          to = parent ? all.find((b) => Number(b.dataset.fold) === parent.start) : undefined;
        }
      } else return;
      e.preventDefault();
      to?.focus();
      to?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    onFocus: (e: FocusEvent<HTMLElement>) => {
      const el = e.target as HTMLElement;
      if (!el.matches('button[data-fold]')) return;
      for (const b of buttons(e.currentTarget)) b.tabIndex = b === el ? 0 : -1;
    },
  };
}

/** В области кода всегда одна кнопка свёртки в порядке Tab: та, что была в фокусе, иначе первая. */
export function keepOneTabStop(root: HTMLElement | null): void {
  if (!root || root.querySelector('button[data-fold][tabindex="0"]')) return;
  root.querySelector<HTMLElement>('button[data-fold]')?.setAttribute('tabindex', '0');
}

/** «Развернуть всё», пока что-то свёрнуто, иначе «Свернуть всё». Нечего сворачивать — кнопки нет. */
export function FoldAllButton({ fold, className }: { fold: CodeFold; className?: string }) {
  const { t } = useTranslation();
  if (!fold.canFold) return null;
  const expand = fold.collapsed.size > 0;
  const label = expand ? t('code.fold.expandAll') : t('code.fold.collapseAll');
  const Icon = expand ? ChevronsUpDown : ChevronsDownUp;
  return (
    <Tooltip content={label}>
      <Button type="button" variant="ghost" size="sm" className={cn('w-8 px-0 text-muted-foreground', className)} aria-label={label} onClick={expand ? fold.expandAll : fold.collapseAll} data-testid="code-fold-all" data-expand={expand || undefined}>
        <Icon aria-hidden />
      </Button>
    </Tooltip>
  );
}

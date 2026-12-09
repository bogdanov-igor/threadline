// Свёртка отформатированного тела: объекты и массивы JSON, элементы XML. Области ищутся по отступам строк, поэтому так же
// сворачивается и тело с отступами по скобкам, которое не разобралось. Чистые функции: что свёрнуто, решает useCode.
import type { HighlightLang } from '@/lib/highlight.ts';

export interface FoldRegion {
  /** Строка с открывающей скобкой или тегом, с 0. */
  start: number;
  /** Строка с закрывающей; null — тело обрезано или скобки не сошлись: закрывающей нет. */
  close: number | null;
  /** Последняя строка области: закрывающая или последняя перед тем, что идёт уже снаружи. */
  end: number;
  /** Сколько областей вокруг: у корня 0. */
  level: number;
  /** Уровень для свёртки: обёртка уровнем не считается. */
  depth: number;
  /** Обёртка: единственная вложенная область своей области, как data в {"data": {…}} или Body в конверте SOAP. */
  sole: boolean;
  /** Прямых потомков: полей объекта, элементов массива, вложенных тегов и строк текста. */
  count: number;
  kind: 'object' | 'array' | 'xml';
}

/** Глубже — свёрнуто сразу: корень и два уровня под ним видны. */
export const FOLD_LEVEL = 2;
/** Область длиннее стольких строк свёрнута сразу. Тело не длиннее помещается целиком и не сворачивается само. */
export const FOLD_LINES = 20;

const indentOf = (line: string) => {
  let n = 0;
  while (line.charCodeAt(n) === 32) n++;
  return n;
};

const closes = (body: string, lang: 'json' | 'xml') => (lang === 'json' ? body[0] === '}' || body[0] === ']' : body.startsWith('</'));

/** Строка открывает область: скобка в конце или открывающий тег без закрывающего на той же строке. */
function opener(body: string, lang: 'json' | 'xml'): FoldRegion['kind'] | null {
  const s = body.trimEnd();
  if (lang === 'json') return s.endsWith('{') ? 'object' : s.endsWith('[') ? 'array' : null;
  if (!s.startsWith('<') || /^<[/?!]/.test(s) || !s.endsWith('>') || s.endsWith('/>') || s.includes('</')) return null;
  return 'xml';
}

/** Области свёртки по порядку строк, родитель перед вложенными. Только JSON и XML. */
export function foldRegions(text: string, lang: HighlightLang): FoldRegion[] {
  if (lang !== 'json' && lang !== 'xml') return [];
  const lines = text.split('\n');
  if (lines.length < 3) return [];
  const out: FoldRegion[] = [];
  const parents: (FoldRegion | null)[] = [];
  const stack: { region: FoldRegion; indent: number; child: number | null }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const indent = indentOf(line);
    const body = line.slice(indent);
    if (body === '') continue;
    if (closes(body, lang)) {
      // Незакрытые глубже: обрезанное тело или несошедшиеся скобки. Их область кончается перед этой строкой.
      while (stack.length > 0 && stack[stack.length - 1]!.indent > indent) stack.pop()!.region.end = i - 1;
      const top = stack[stack.length - 1];
      if (top && top.indent === indent) {
        top.region.close = i;
        top.region.end = i;
        stack.pop();
      }
      continue;
    }
    // Строка текста XML бывает левее своего тега: она остаётся внутри, потомком считается только строка на отступе потомков.
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.child ??= indent;
      if (indent === parent.child) parent.region.count++;
    }
    const kind = opener(body, lang);
    if (kind && i + 1 < lines.length && indentOf(lines[i + 1]!) > indent) {
      const region: FoldRegion = { start: i, close: null, end: lines.length - 1, level: stack.length, depth: 0, sole: false, count: 0, kind };
      out.push(region);
      parents.push(parent?.region ?? null);
      stack.push({ region, indent, child: null });
    }
  }
  // Обёртка не прибавляет уровня: содержимое конверта и {"data": …} видно так же, как содержимое корня. Родитель идёт раньше потомков.
  const inner = new Map<FoldRegion, number>();
  for (const p of parents) if (p) inner.set(p, (inner.get(p) ?? 0) + 1);
  out.forEach((r, k) => {
    const p = parents[k];
    r.sole = p !== null && p !== undefined && inner.get(p) === 1;
    r.depth = !p ? 0 : r.sole ? p.depth : p.depth + 1;
  });
  return out.filter((r) => r.end > r.start);
}

/** Строки, которые область прячет в свёрнутом виде: между открывающей и закрывающей. Обе остаются на экране одной строкой. */
export const hiddenLines = (r: FoldRegion): [number, number] => [r.start + 1, r.close === null ? r.end : r.close - 1];

/** Свёрнута ли область сразу: глубже второго уровня или длиннее предела. Корень, обёртка и короткое тело — нет. */
export function foldedByDefault(r: FoldRegion, totalLines: number): boolean {
  if (r.level === 0 || r.sole || totalLines <= FOLD_LINES) return false;
  const [from, to] = hiddenLines(r);
  return r.depth > FOLD_LEVEL || to - from + 1 > FOLD_LINES;
}

/** Номера строк по смещениям в тексте: совпадение раскрывает область, в которой стоит. */
export function linesOf(text: string, offsets: readonly number[]): number[] {
  const sorted = [...offsets].sort((a, b) => a - b);
  const out: number[] = [];
  let line = 0;
  let at = 0;
  for (const o of sorted) {
    while (at < o) {
      const next = text.indexOf('\n', at);
      if (next < 0 || next >= o) break;
      line++;
      at = next + 1;
    }
    if (out[out.length - 1] !== line) out.push(line);
  }
  return out;
}

/** Есть ли среди отсортированных строк спрятанная областью. */
export function hidesAny(r: FoldRegion, sortedLines: readonly number[]): boolean {
  const [from, to] = hiddenLines(r);
  let lo = 0;
  let hi = sortedLines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedLines[mid]! < from) lo = mid + 1;
    else hi = mid;
  }
  return lo < sortedLines.length && sortedLines[lo]! <= to;
}

/** Общий выбор: как решено по умолчанию, всё раскрыто или всё свёрнуто до полей корня. */
export type FoldBase = 'auto' | 'open' | 'closed';

/**
 * Свёрнутые области: начала их строк. Выбор человека по области важнее общего; область с совпадением или строкой причины
 * раскрыта, пока человек сам её не свернул.
 */
export function collapsedStarts(regions: readonly FoldRegion[], totalLines: number, base: FoldBase, overrides: ReadonlyMap<number, boolean>, keepOpen: readonly number[]): Set<number> {
  const out = new Set<number>();
  for (const r of regions) {
    const own = overrides.get(r.start);
    const folded = own ?? (r.level > 0 && base !== 'open' && !hidesAny(r, keepOpen) && (base === 'closed' || foldedByDefault(r, totalLines)));
    if (folded) out.add(r.start);
  }
  return out;
}

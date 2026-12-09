// Маски включаются и выключаются в одной точке, mask-gate.ts, по постоянной сборки MASKS_ON.
// По умолчанию она true, записана буквально, и функции точки — те же функции masking.ts, mask-pass.ts и mask-kinds.ts.
// Импорт функции маскирования в обход точки и чтение флага в другом месте этот тест называет.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MASKS_ON } from '../build-flags.ts';
import type { ViewRecord } from './api.ts';
import * as gate from './mask-gate.ts';
import * as table from './mask-kinds.ts';
import * as kinds from './mask-pass.ts';
import * as base from './masking.ts';
import * as search from './index.ts';

const HERE = import.meta.dirname;
const REPO = resolve(HERE, '../../../..');
const RAW = new Set([join(HERE, 'masking.ts'), join(HERE, 'mask-pass.ts'), join(HERE, 'mask-kinds.ts')]);
/** Кому можно звать эти модули напрямую: им самим и точке. */
const OWN = new Set([...RAW, join(HERE, 'mask-gate.ts')]);
const FLAGS = resolve(HERE, '../build-flags.ts');
/** Функции маскирования точки. Кроме них точка отдаёт только masksOn — состояние масок для ответов и интерфейса. */
const GATED = Object.keys(gate).filter((k) => typeof (gate as Record<string, unknown>)[k] === 'function').sort();
const SOURCES = ['packages/core/src', 'apps/server/src', 'apps/web/src'];

/** Исходники без тестов: .ts и .tsx, кроме *.test.* и папок test. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && e.name !== 'test') out.push(...sources(path));
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

const ALL = SOURCES.flatMap((d) => sources(join(REPO, d)));
const rel = (path: string) => relative(REPO, path).split(sep).join('/');

/** Модуль masking.ts, mask-pass.ts или mask-kinds.ts по пути импорта: относительному или с папкой search в конце. */
function rawTarget(file: string, spec: string): string | null {
  if (spec.startsWith('.')) {
    const path = resolve(dirname(file), spec);
    return RAW.has(path) ? path : null;
  }
  return /\/search\/(masking|mask-pass|mask-kinds)\.ts$/.test(spec) ? spec : null;
}

/** Обходы точки в файле: импорт или реэкспорт функции маскирования из этих модулей, импорт модуля целиком. */
function bypasses(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  for (const st of src.statements) {
    if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    if (rawTarget(file, st.moduleSpecifier.text) === null) continue;
    if (ts.isImportDeclaration(st)) {
      const b = st.importClause?.namedBindings;
      if (st.importClause?.isTypeOnly) continue;
      if (b && ts.isNamespaceImport(b)) out.push(`${rel(file)}: import * from ${st.moduleSpecifier.text}`);
      if (b && ts.isNamedImports(b)) for (const s of b.elements) if (!s.isTypeOnly && GATED.includes((s.propertyName ?? s.name).text)) out.push(`${rel(file)}: ${(s.propertyName ?? s.name).text}`);
    } else if (st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const s of st.exportClause.elements) if (GATED.includes((s.propertyName ?? s.name).text)) out.push(`${rel(file)}: export ${(s.propertyName ?? s.name).text}`);
    }
  }
  return out;
}

describe('маски по умолчанию включены', () => {
  it('MASKS_ON — true', () => {
    expect(MASKS_ON).toBe(true);
  });

  it('значение записано буквально: без импортов, окружения и параметров', () => {
    const text = readFileSync(FLAGS, 'utf8');
    const src = ts.createSourceFile(FLAGS, text, ts.ScriptTarget.ESNext, true);
    const statements = src.statements.filter((s) => !ts.isEmptyStatement(s));
    expect(statements).toHaveLength(1);
    const st = statements[0]!;
    expect(ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const).toBeTruthy();
    const decl = (st as ts.VariableStatement).declarationList.declarations;
    expect(decl).toHaveLength(1);
    expect(decl[0]!.name.getText()).toBe('MASKS_ON');
    expect(decl[0]!.initializer?.kind).toBe(ts.SyntaxKind.TrueKeyword);
  });

  it.each(GATED)('%s точки — та же функция, что в masking.ts, mask-pass.ts или mask-kinds.ts', (name) => {
    const own = (base as Record<string, unknown>)[name] ?? (kinds as Record<string, unknown>)[name] ?? (table as Record<string, unknown>)[name];
    expect(typeof own).toBe('function');
    expect((gate as Record<string, unknown>)[name]).toBe(own);
  });

  it.each(GATED)('%s из @threadline/core/search идёт из точки', (name) => {
    expect((search as Record<string, unknown>)[name]).toBe((gate as Record<string, unknown>)[name]);
  });

  it('masksOn — true, и наружу он идёт из точки', () => {
    expect(gate.masksOn).toBe(true);
    expect(search.masksOn).toBe(true);
    expect(Object.keys(gate).filter((k) => !GATED.includes(k))).toEqual(['masksOn']);
  });

  it('номер карты и пароль по умолчанию скрыты', () => {
    const line = 'pan=4111111111111111 password=hunter22';
    expect(search.maskText(line, new Set())).not.toContain('4111111111111111');
    expect(search.maskText(line, new Set())).not.toContain('hunter22');
  });
});

describe('точка одна', () => {
  it('исходники найдены во всех трёх пакетах', () => {
    for (const d of SOURCES) expect(ALL.some((f) => rel(f).startsWith(d)), d).toBe(true);
  });

  it('функции маскирования берутся только из точки', () => {
    expect(ALL.filter((f) => !OWN.has(f)).flatMap(bypasses)).toEqual([]);
  });

  it('флаг читает только точка; остальные — её masksOn', () => {
    const readers = ALL.filter((f) => f !== FLAGS && /\bMASKS_ON\b|build-flags/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(readers).toEqual(['packages/core/src/search/mask-gate.ts']);
    // masksOn не выводится из флага заново: его определяет только точка.
    const defining = ALL.filter((f) => /\b(?:const|let|var|function)\s+masksOn\b/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(defining).toEqual(['packages/core/src/search/mask-gate.ts']);
  });
});

describe('сборка с выключенными масками', () => {
  afterEach(() => {
    vi.doUnmock('../build-flags.ts');
    vi.resetModules();
  });

  const record = {
    id: 'r1',
    title: 'POST /v1/cards/lookup',
    message: 'card 4111111111111111',
    component: 'cards',
    http: { method: 'POST', uri: '/v1/cards/4111111111111111?token=abcdef123456', status: 200, durationMs: 5, pairId: null, noResponse: false, pending: false },
    sections: { headers: { Authorization: 'Bearer abcdef123456' }, body: '{"pan":"4111111111111111","password":"hunter22"}', payload: { phone: '+447700900001' }, context: null },
    raw: '{"pan":"4111111111111111","password":"hunter22"}',
  } as unknown as ViewRecord;

  it('каждая функция точки отдаёт значение как есть', async () => {
    vi.resetModules();
    vi.doMock('../build-flags.ts', () => ({ MASKS_ON: false }));
    const off = await import('./mask-gate.ts');
    const keep = new Set<string>();
    const line = 'pan=4111111111111111 password=hunter22';
    const deep = { password: 'hunter22', card_number: '4111111111111111', nested: { token: 'abcdef123456' } };
    expect(base.maskText(line, keep)).not.toBe(line);
    expect(off.maskText(line, keep)).toBe(line);
    expect(off.maskDeep(deep, keep)).toEqual(deep);
    expect(off.maskDeepOpeningCards(deep, keep)).toEqual(deep);
    expect(off.maskPan('4111111111111111')).toBe('4111111111111111');
    expect(off.notingHiddenCards(() => off.maskDeep(deep, keep))).toEqual({ value: deep, cardHidden: false });
    expect(off.maskKindsText('+447700900001', kinds.ALL_KINDS_MASKING.strict, keep)).toBe('+447700900001');
    expect(off.maskKindsDeep(deep, kinds.ALL_KINDS_MASKING.strict, keep)).toEqual(deep);
    expect(off.maskKindsEnvelope(deep, kinds.ALL_KINDS_MASKING.strict, keep)).toEqual(deep);
    expect(off.formatKind('phone', '+447700900001')).toBe('+447700900001');
    const m = off.maskKindsRecord(record, kinds.ALL_KINDS_MASKING, keep);
    expect(m.record).toEqual(record);
    expect(m.record).not.toBe(record);
    expect([...m.hits]).toEqual([]);
    expect(m.openSections).toBeNull();
    expect(off.openRecordOf(record, kinds.ALL_KINDS_MASKING.strict, keep)).toEqual({ id: 'r1', uri: record.http!.uri, sections: record.sections, raw: record.raw });
    expect(table.kindsStayingHidden('link')).toContain('card_number');
    expect(off.kindsStayingHidden('link')).toEqual([]);
    expect(table.hiddenInDetails('card_number', 'link', false)).toBe(true);
    expect(off.hiddenInDetails('card_number', 'link', false)).toBe(false);
    expect(off.masksOn).toBe(false);
    expect(Object.keys(off).filter((k) => typeof (off as Record<string, unknown>)[k] === 'function').sort()).toEqual(GATED);
  });
});

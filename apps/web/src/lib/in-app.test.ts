import { describe, expect, it, vi } from 'vitest';
import {
  allowContextMenu,
  allowDrag,
  EDITABLE,
  enableInApp,
  IN_APP_CLASS,
  inAppOf,
  isSelectAllKeys,
  NO_DRAG,
  SELECT_ALL_SCOPE,
  selectAllPlan,
} from './in-app.ts';

// Тесты идут без DOM: узлы — подделки с closest и contains. Настоящие правила выделения и клавиши в браузере проверяет e2e/in-app.spec.ts.

interface FakeNode {
  name: string;
  parentElement: FakeNode | null;
  closest(selector: string): FakeNode | null;
  contains(other: FakeNode | null): boolean;
}

/** Элемент: closest узнаёт только те селекторы модуля, которым он отвечает сам, дальше ищет у родителей. */
function node(name: string, matches: readonly string[] = [], parent: FakeNode | null = null): FakeNode {
  const self: FakeNode = {
    name,
    parentElement: parent,
    closest: (selector) => (matches.includes(selector) ? self : (parent?.closest(selector) ?? null)),
    contains: (other) => {
      for (let n = other; n; n = n.parentElement) if (n === self) return true;
      return false;
    },
  };
  return self;
}
/** Текст внутри элемента: без closest, как настоящий узел текста. */
const text = (parent: FakeNode) => ({ parentElement: parent });

const el = (n: unknown) => n as Element;

interface FakeSelection {
  anchorNode: unknown;
  isCollapsed: boolean;
  containsNode: (n: unknown, partly: boolean) => boolean;
  selectAllChildren: ReturnType<typeof vi.fn>;
}
function selection(anchor: unknown = null, covered: readonly unknown[] = []): FakeSelection {
  return {
    anchorNode: anchor,
    isCollapsed: covered.length === 0,
    containsNode: (n) => covered.includes(n),
    selectAllChildren: vi.fn(),
  };
}
const sel = (s: FakeSelection | null) => s as unknown as Selection;

const body = node('body');
const header = node('header', [], body);
const heading = node('h2', [], body);
const input = node('input', [EDITABLE], body);
const editor = node('cm-editor', [EDITABLE], body);
const dialog = node('dialog', [], body);
const pre = node('pre', [SELECT_ALL_SCOPE], dialog);
const line = node('span', [], pre);
const wrapButton = node('button', [], dialog);
const link = node('a', [NO_DRAG], header);
const icon = node('svg', [NO_DRAG], link);

describe('признак из /api/auth/me', () => {
  it('приложение — только при masksOff: true; без поля, при false и без ответа — браузер', () => {
    expect(inAppOf({ masksOff: true })).toBe(true);
    expect(inAppOf({})).toBe(false);
    expect(inAppOf({ masksOff: false })).toBe(false);
    expect(inAppOf(undefined)).toBe(false);
  });
});

describe('isSelectAllKeys', () => {
  const keys = (over: Partial<KeyboardEvent>) => ({
    code: 'KeyA',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...over,
  });

  it('Cmd+A и Ctrl+A по физической клавише, и на русской раскладке', () => {
    expect(isSelectAllKeys(keys({ metaKey: true }))).toBe(true);
    expect(isSelectAllKeys(keys({ ctrlKey: true }))).toBe(true);
  });

  it('без модификатора, с Shift или Alt и другая клавиша — не то', () => {
    expect(isSelectAllKeys(keys({}))).toBe(false);
    expect(isSelectAllKeys(keys({ metaKey: true, shiftKey: true }))).toBe(false);
    expect(isSelectAllKeys(keys({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(isSelectAllKeys(keys({ code: 'KeyC', metaKey: true }))).toBe(false);
  });
});

describe('selectAllPlan', () => {
  it('в поле ввода и в CodeMirror поле выделяет себя само', () => {
    expect(selectAllPlan(el(input), sel(selection()))).toBe('field');
    expect(selectAllPlan(el(editor), sel(selection()))).toBe('field');
  });

  it('блок кода с фокусом: выделяется только он', () => {
    expect(selectAllPlan(el(pre), sel(selection()))).toBe(pre);
  });

  it('блок без фокуса, курсор в его тексте: выделяется он, если фокус на странице или окне вокруг', () => {
    expect(selectAllPlan(el(body), sel(selection(text(line))))).toBe(pre);
    expect(selectAllPlan(el(dialog), sel(selection(text(line))))).toBe(pre);
    expect(selectAllPlan(null, sel(selection(text(line))))).toBe(pre);
  });

  it('фокус на кнопке рядом с кодом: прежний курсор в коде не в счёт', () => {
    expect(selectAllPlan(el(wrapButton), sel(selection(text(line))))).toBeNull();
  });

  it('на оформлении — ничего: ни шапка, ни заголовок не выделяются', () => {
    expect(selectAllPlan(el(body), sel(selection()))).toBeNull();
    expect(selectAllPlan(el(body), sel(selection(text(heading))))).toBeNull();
    expect(selectAllPlan(el(link), sel(null))).toBeNull();
  });
});

describe('меню и перетаскивание', () => {
  it('меню браузера — в поле и на выделенном тексте; на оформлении и мимо выделения его нет', () => {
    expect(allowContextMenu(el(input), sel(selection()))).toBe(true);
    expect(allowContextMenu(el(line), sel(selection(text(line), [line])))).toBe(true);
    expect(allowContextMenu(el(heading), sel(selection(text(line), [line])))).toBe(false);
    expect(allowContextMenu(el(heading), sel(selection()))).toBe(false);
    expect(allowContextMenu(el(link), sel(null))).toBe(false);
  });

  it('картинка, значок и ссылка не тащатся, выделенный текст тащится', () => {
    expect(allowDrag(el(link))).toBe(false);
    expect(allowDrag(el(icon))).toBe(false);
    expect(allowDrag(text(line) as unknown as EventTarget)).toBe(true);
    expect(allowDrag(el(line))).toBe(true);
  });
});

describe('enableInApp', () => {
  function page(active: unknown, picked: FakeSelection | null) {
    const classes = new Set<string>();
    const doc = Object.assign(new EventTarget(), {
      documentElement: {
        classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) },
      },
      activeElement: active,
      getSelection: () => picked,
    });
    return { doc, classes };
  }
  const event = (type: string, props: Record<string, unknown> = {}, target?: unknown) => {
    const e = Object.assign(new Event(type, { cancelable: true }), {
      isComposing: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      ...props,
    });
    if (target !== undefined) Object.defineProperty(e, 'target', { value: target });
    return e;
  };
  const selectAll = () => event('keydown', { code: 'KeyA', metaKey: true });

  it('класс in-app на <html>, выключение снимает класс и обработчики', () => {
    const { doc, classes } = page(body, selection());
    const off = enableInApp(doc as unknown as Document);
    expect(classes.has(IN_APP_CLASS)).toBe(true);
    const before = selectAll();
    doc.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(true);
    off();
    expect(classes.has(IN_APP_CLASS)).toBe(false);
    const after = selectAll();
    doc.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it('Cmd+A: в поле — как обычно, в блоке кода — только его текст, на странице — ничего', () => {
    const field = page(input, selection());
    enableInApp(field.doc as unknown as Document);
    const inField = selectAll();
    field.doc.dispatchEvent(inField);
    expect(inField.defaultPrevented).toBe(false);

    const picked = selection();
    const code = page(pre, picked);
    enableInApp(code.doc as unknown as Document);
    const inCode = selectAll();
    code.doc.dispatchEvent(inCode);
    expect(inCode.defaultPrevented).toBe(true);
    expect(picked.selectAllChildren).toHaveBeenCalledWith(pre);

    const none = selection();
    const chrome = page(body, none);
    enableInApp(chrome.doc as unknown as Document);
    const onPage = selectAll();
    chrome.doc.dispatchEvent(onPage);
    expect(onPage.defaultPrevented).toBe(true);
    expect(none.selectAllChildren).not.toHaveBeenCalled();
  });

  it('другие клавиши и уже обработанное нажатие не трогает: CodeMirror выделяет сам', () => {
    const { doc } = page(body, selection());
    enableInApp(doc as unknown as Document);
    const copy = event('keydown', { code: 'KeyC', metaKey: true });
    doc.dispatchEvent(copy);
    expect(copy.defaultPrevented).toBe(false);
    const handled = selectAll();
    handled.preventDefault();
    const picked = selection();
    const own = page(pre, picked);
    enableInApp(own.doc as unknown as Document);
    own.doc.dispatchEvent(handled);
    expect(picked.selectAllChildren).not.toHaveBeenCalled();
  });

  it('меню на оформлении и перетаскивание ссылки отменены, меню в поле осталось', () => {
    const { doc } = page(body, selection());
    enableInApp(doc as unknown as Document);
    const chromeMenu = event('contextmenu', {}, heading);
    doc.dispatchEvent(chromeMenu);
    expect(chromeMenu.defaultPrevented).toBe(true);
    const fieldMenu = event('contextmenu', {}, input);
    doc.dispatchEvent(fieldMenu);
    expect(fieldMenu.defaultPrevented).toBe(false);
    const drag = event('dragstart', {}, icon);
    doc.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);
  });
});

// Окно приложения для компьютера ведёт себя как программа, а не как страница: оформление не выделяется, Cmd/Ctrl+A не берёт всю страницу,
// картинки и ссылки не вытаскиваются из окна, меню браузера — только в поле и на выделенном тексте. В браузере всё как обычно.
// Признак приходит из /api/auth/me: masksOff бывает только в сборке приложения. Что выделяется, задают правила html.in-app в styles/index.css.
import type { AuthMe } from '@threadline/core/access';
import { useEffect } from 'react';

export const IN_APP_CLASS = 'in-app';

/** Поле ввода: Cmd/Ctrl+A и меню с «Копировать» и «Вставить» остаются ему. CodeMirror выделяет свой текст сам. */
export const EDITABLE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor';
/** Блок кода и окно тела: Cmd/Ctrl+A выделяет только их текст. */
export const SELECT_ALL_SCOPE = 'pre';
/** Картинки, значки и ссылки не перетаскиваются: окно программы, а не страница. */
export const NO_DRAG = 'img, svg, a';

/** Сборка приложения: сервер сказал это в /api/auth/me. На сервере поля нет. */
export const inAppOf = (me: Pick<AuthMe, 'masksOff'> | undefined): boolean => me?.masksOff === true;

/** Cmd+A и Ctrl+A по физической клавише: на русской раскладке это Cmd+Ф. Как и у сохранения формы, годится любой из двух. */
export const isSelectAllKeys = (
  e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): boolean => e.code === 'KeyA' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;

/** Элемент узла: сам элемент или родитель текста. Без instanceof: модульные тесты идут без DOM. */
function elementOf(node: EventTarget | Node | null | undefined): Element | null {
  if (!node) return null;
  if ('closest' in node) return node as Element;
  return (node as Node).parentElement ?? null;
}

/**
 * Что делает Cmd/Ctrl+A. 'field' — поле выделяет себя само. Элемент — блок кода с фокусом или с курсором внутри: выделяется только он.
 * null — ничего: страница с кнопками и заголовками в программе целиком не выделяется.
 */
export function selectAllPlan(
  focused: Element | null,
  selection: Selection | null,
): 'field' | Element | null {
  if (focused?.closest(EDITABLE)) return 'field';
  const scope = focused?.closest(SELECT_ALL_SCOPE);
  if (scope) return scope;
  // Блок без остановки Tab (код документации с переносом строк): после нажатия мышью курсор в его тексте, а фокус на странице или окне вокруг.
  const anchor = elementOf(selection?.anchorNode);
  if (!anchor || (focused && !focused.contains(anchor))) return null;
  return anchor.closest(SELECT_ALL_SCOPE);
}

/** Меню браузера: в поле и на выделенном тексте, там в нём «Копировать». На оформлении меню страницы с «Обновить» не нужно. */
export function allowContextMenu(target: EventTarget | null, selection: Selection | null): boolean {
  if (elementOf(target)?.closest(EDITABLE)) return true;
  return !!target && !!selection && !selection.isCollapsed && selection.containsNode(target as Node, true);
}

/** Перетаскивание: выделенный текст можно, картинку, значок и ссылку нельзя. Текст тащится узлом текста, у него нет closest. */
export const allowDrag = (target: EventTarget | null): boolean =>
  !(target && 'closest' in target && (target as Element).closest(NO_DRAG));

/** Класс in-app на <html> и обработчики клавиш, меню и перетаскивания. Возвращает выключение. */
export function enableInApp(doc: Document): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || !isSelectAllKeys(e)) return;
    const selection = doc.getSelection();
    const plan = selectAllPlan(doc.activeElement, selection);
    if (plan === 'field') return;
    e.preventDefault();
    if (plan) selection?.selectAllChildren(plan);
  };
  const onMenu = (e: MouseEvent) => {
    if (!allowContextMenu(e.target, doc.getSelection())) e.preventDefault();
  };
  const onDrag = (e: DragEvent) => {
    if (!allowDrag(e.target)) e.preventDefault();
  };
  doc.documentElement.classList.add(IN_APP_CLASS);
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('contextmenu', onMenu);
  doc.addEventListener('dragstart', onDrag);
  return () => {
    doc.documentElement.classList.remove(IN_APP_CLASS);
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('contextmenu', onMenu);
    doc.removeEventListener('dragstart', onDrag);
  };
}

/** В приложении — вид программы, в браузере ничего не меняется. */
export function useInApp(on: boolean): void {
  useEffect(() => (on ? enableInApp(document) : undefined), [on]);
}

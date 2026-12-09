// Куда ведёт «Сообщить о проблеме». Тупика нет: пункт либо делает своё дело, либо его нет.
// - Сервер отправляет сообщения (Telegram настроен) — форма с описанием и короткой ссылкой.
// - Иначе, если в настройках сервиса есть ссылка на контакт поддержки, — пункт открывает её.
// - Есть только текст контакта — форма показывает его вместо поля описания.
// - Локальный режим и приложение для компьютера — новая задача на GitHub: форма собирает описание, версию и шаблон страницы.
// - На сервере без отправки и контакта пункта нет: обращение о внутреннем проекте в открытый репозиторий не ведём.
// Ответ контакта поддержки читается вместе с шапкой (contact.ts): открытие меню запросов не отправляет. Файл нужен только меню,
// «О Threadline» и форме, в главный чанк он не входит.
import { reportPage } from '@threadline/core';
import type { AuthMe } from '@threadline/core/access';
import { safeHttpsUrl, type SupportContact } from '@threadline/core/settings';
import { useMe } from '@/features/auth/access.tsx';
import { useSupportContact } from './contact.ts';

export type ReportRoute = { kind: 'send' } | { kind: 'contact'; url: string } | { kind: 'contact-text' } | { kind: 'github' };

export const GITHUB_REPO = 'https://github.com/bogdanov-igor/threadline';

/**
 * Куда ведёт пункт. null — пункта нет. Пока ответа нет или он не пришёл, — форма: так было всегда, и сбой ответа о контакте
 * не отнимает пункт там, где отправка работает. Ссылка контакта проверяется и здесь: ответ не единственная защита.
 */
export function reportRoute(contact: Partial<SupportContact> | undefined, me: Pick<AuthMe, 'local' | 'masksOff'> | undefined): ReportRoute | null {
  if (!contact || contact.send !== false) return { kind: 'send' };
  if (contact.url && safeHttpsUrl(contact.url)) return { kind: 'contact', url: contact.url };
  if (contact.text) return { kind: 'contact-text' };
  if (me?.local === true || me?.masksOff === true) return { kind: 'github' };
  return null;
}

export function useReportRoute(): ReportRoute | null {
  const contact = useSupportContact();
  const me = useMe().data;
  return reportRoute(contact.isError ? undefined : contact.data, me);
}

/** Предел длины адреса задачи: GitHub и браузеры принимают адреса около 8000 знаков, кириллица в адресе в шесть раз длиннее. */
const URL_LIMIT = 7000;
const TITLE_MAX = 80;

/**
 * Адрес новой задачи на GitHub: описание, версия и шаблон страницы без значений. Длинное описание обрезается так, чтобы адрес
 * поместился; заголовок — первая строка описания. Значения поиска и записей сюда не попадают: их форма не читает.
 */
export function githubIssueUrl({ text, version, path }: { text: string; version: string | undefined; path: string }): string {
  const meta = ['---', `Threadline ${version ?? '?'}`, `Page: ${reportPage(path)}`].join('\n');
  const build = (body: string) => {
    const first = body.split('\n', 1)[0]!.trim();
    const title = first.length > TITLE_MAX ? `${first.slice(0, TITLE_MAX - 1).trimEnd()}…` : first;
    return `${GITHUB_REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(`${body}\n\n${meta}`)}`;
  };
  let body = text.trim();
  let url = build(body);
  while (url.length > URL_LIMIT && body.length > 0) {
    body = body.slice(0, Math.floor(body.length * 0.85)).trimEnd();
    url = build(`${body}…`);
  }
  return url;
}

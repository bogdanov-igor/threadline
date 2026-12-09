// Форма подключения хранилища локального режима: тело запроса, обязательные поля и разметка входа в Grafana.
// Нажатия, проверку и сохранение проверяет сквозной тест local.spec.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import '../../i18n/index.ts';
import i18n from '@/i18n/index.ts';
import en from './en.json';
import ru from './ru.json';
import { EMPTY, invalidKey, missingFields, serverFieldErrors, StorageForm, toInput, type Draft, type InvalidKey } from './StoragesPage.tsx';

i18n.addResourceBundle('ru', 'translation', { local: ru }, true, true);
i18n.addResourceBundle('en', 'translation', { local: en }, true, true);

const grafana = (over: Partial<Draft> = {}): Draft => ({ ...EMPTY, url: ' https://grafana.example ', ...over });

function html(initial: Draft): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <StorageForm taken={[]} onSaved={() => {}} initial={initial} />
    </QueryClientProvider>,
  );
}

/** Поле ввода по имени: весь тег input. */
const input = (page: string, name: string) => new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(page)?.[0];

describe('тело запроса', () => {
  it('Grafana с токеном: вход bearer и токен без пробелов по краям, логина и пароля нет', () => {
    expect(toInput(grafana({ token: ' glsa_x ', username: 'viewer', password: 'pw' }))).toEqual({
      id: 'grafana',
      type: 'loki-grafana',
      url: 'https://grafana.example',
      scopeLabel: 'namespace',
      datasource: { name: 'Loki' },
      auth: 'bearer',
      token: 'glsa_x',
    });
  });

  it('Grafana с логином и паролем: вход basic, пароль как введён, токена нет', () => {
    const body = toInput(grafana({ grafanaAuth: 'basic', token: 'glsa_x', username: ' viewer ', password: ' secret pw ' }));
    expect(body).toMatchObject({ type: 'loki-grafana', auth: 'basic', username: 'viewer', password: ' secret pw ' });
    expect(body).not.toHaveProperty('token');
  });

  it('Loki напрямую: выбор входа Grafana на тело не влияет', () => {
    const body = toInput(grafana({ type: 'loki', url: 'http://localhost:3100', grafanaAuth: 'basic', auth: 'bearer', token: 't0ken' }));
    expect(body).toMatchObject({ type: 'loki', auth: 'bearer', token: 't0ken' });
    expect(body).not.toHaveProperty('username');
  });
});

describe('обязательные поля', () => {
  it('Grafana с токеном требует токен, с логином и паролем — оба, но не токен', () => {
    expect(missingFields(grafana())).toEqual(['token']);
    expect(missingFields(grafana({ grafanaAuth: 'basic' }))).toEqual(['username', 'password']);
    expect(missingFields(grafana({ grafanaAuth: 'basic', username: 'viewer', password: ' ' }))).toEqual([]);
    expect(missingFields(grafana({ grafanaAuth: 'basic', username: 'viewer', password: 'pw', ds: ' ' }))).toEqual(['datasource']);
  });

  it('ошибка поля входа на английском интерфейсе называет Grafana или Loki по типу', () => {
    expect(invalidKey('auth', 'loki-grafana')).toBe('grafanaAuth');
    expect(invalidKey('auth', 'loki')).toBe('auth');
    const text = (key: InvalidKey) => i18n.getFixedT('en')(`local.form.invalid.${key}`);
    expect(serverFieldErrors({ auth: 'вход в Grafana', password: 'нужен пароль' }, 'loki-grafana', false, text)).toEqual({
      auth: 'Choose how to sign in to Grafana',
      password: 'A password up to 1024 characters, without control characters',
    });
  });
});

describe('разметка входа в Grafana', () => {
  it('по умолчанию токен сервисного аккаунта: поле пароля, логина нет, выбор из двух вариантов', () => {
    const page = html(grafana({ token: 'glsa_secret_value' }));
    expect(page).toContain('Вход в Grafana');
    expect(page).toMatch(/data-testid="local-grafana-auth-token"[^>]*>Токен сервисного аккаунта</);
    expect(page).toMatch(/data-testid="local-grafana-auth-basic"[^>]*>Логин и пароль</);
    expect(input(page, 'token')).toContain('type="password"');
    expect(input(page, 'username')).toBeUndefined();
    expect(page).not.toContain('local-grafana-basic-hint');
  });

  it('логин и пароль: поле пароля скрыто, токена нет, подсказка про auth.basic, SSO и роль Viewer', () => {
    const page = html(grafana({ grafanaAuth: 'basic', username: 'viewer', password: 'secret' }));
    expect(page).toMatch(/aria-pressed="true"[^>]*data-testid="local-grafana-auth-basic"/);
    expect(input(page, 'username')).toContain('value="viewer"');
    expect(input(page, 'password')).toContain('type="password"');
    expect(input(page, 'token')).toBeUndefined();
    const hint = /data-testid="local-grafana-basic-hint"[^>]*>([^<]*)</.exec(page)?.[1] ?? '';
    for (const part of ['auth.basic', 'SSO', 'Viewer']) expect(hint).toContain(part);
  });

  it('у Loki напрямую выбора входа Grafana нет', () => {
    const page = html(grafana({ type: 'loki', id: 'loki', url: 'http://localhost:3100' }));
    expect(page).not.toContain('local-grafana-auth-basic');
    expect(page).toContain('local-auth-basic');
  });
});

// Снимки для страниц «Установка и настройка».
export default [
  // Страница «Настройки сервиса» после проверки хранилища.
  {
    name: 'admin-status',
    path: '/admin/status',
    role: 'admin',
    viewport: { width: 1100, height: 720 },
    async actions(page) {
      await page.getByTestId('store-probe').first().click();
      await page.getByText('Работает', { exact: true }).first().waitFor();
    },
    crop: (page) => page.getByRole('main'),
  },
  // Метка в шапке, когда вход выключен.
  {
    name: 'admin-login-off',
    path: '/about',
    viewport: { width: 1280, height: 400 },
    crop: (page) => page.getByTestId('header-actions'),
    pad: 8,
  },
  // Форма подключения хранилища локального режима, вход в Grafana логином и паролем. Сервер снимков не в локальном режиме:
  // ответ /api/auth/me получает local: true, список хранилищ пуст. Наружу ничего не уходит, форма только заполнена.
  {
    name: 'admin-local-grafana',
    path: '/admin/storages',
    viewport: { width: 1280, height: 900 },
    async actions(page) {
      await page.route('**/api/auth/me', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, json: { ...(await res.json()), local: true } });
      });
      await page.route('**/api/local/storages', (route) => route.fulfill({ json: { storages: [], file: '~/.threadline/storages.json', realStores: 0 } }));
      await page.reload();
      const form = page.getByTestId('local-storage-form');
      await form.getByTestId('local-grafana-auth-basic').click();
      await form.locator('input[name="url"]').fill('https://grafana.example');
      await form.locator('input[name="username"]').fill('threadline-viewer');
      await form.locator('input[name="password"]').fill('synthetic-password');
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
    },
    crop: (page) => page.getByTestId('local-storage-form'),
  },
  // Кнопка с инициалами, когда вход включён.
  {
    name: 'admin-login-on',
    path: '/about',
    role: 'admin',
    viewport: { width: 1280, height: 400 },
    crop: (page) => page.getByTestId('header-actions'),
    pad: 8,
  },
];

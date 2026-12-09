import { expect, test, type Page } from '@playwright/test';
import { MOCK_POLL } from '../../server/src/backends/mock/dataset-pay.ts';

// Опрос статуса QR-платежа из демо-набора: 250 одинаковых опросов за четыре минуты, один посреди серии упал.
// Поиск по пользователю упирается в предел запросов (200): список показывает самые свежие и сворачивает одинаковые подряд.

const results = (page: Page) => page.getByTestId('search-results');
const list = (page: Page) => page.getByRole('list', { name: 'Найденные запросы' });
const rows = (page: Page) => list(page).getByRole('listitem');
const repeats = (page: Page) => page.getByTestId('repeat-row');

async function searchPolls(page: Page) {
  await page.goto('/pay/demo');
  const input = page.getByRole('textbox', { name: 'Значения для поиска' });
  await input.fill(MOCK_POLL.userId);
  await input.press('Enter');
  // 6 часов: опросы в первых двух часах с конца, сколько бы ни шёл прогон.
  await page.getByRole('group', { name: 'Период' }).getByRole('button', { name: '6 ч', exact: true }).click();
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(results(page)).toHaveAttribute('data-status', 'done', { timeout: 20_000 });
}

test.describe('сверх предела и повторы', () => {
  test('показаны 200 самых свежих из 250: спокойная полоса, одинаковые опросы — две строки «Повтор», сбой между ними', async ({ page }) => {
    await searchPolls(page);
    await expect(page.getByTestId('results-summary')).toContainText('Найдено 250 запросов · показаны последние 200');
    const notice = page.locator('[data-notice="too-many"]');
    await expect(notice).toContainText('Показаны последние 200 из 250 запросов');
    await expect(notice).toContainText('Сузьте период, чтобы увидеть остальные.');
    await expect(notice).not.toContainText('Слишком много');
    await expect(page.getByRole('tab', { name: /Запросы/ })).toContainText('200');

    await expect(rows(page)).toHaveCount(3);
    await expect(repeats(page)).toHaveCount(2);
    await expect(repeats(page).nth(0)).toContainText('Повтор ×149');
    await expect(repeats(page).nth(1)).toContainText('Повтор ×50');
    await expect(repeats(page).nth(0)).toContainText('GET /v1/users/{user}/qr/{qr}');
    await expect(repeats(page).nth(0)).toHaveAttribute('aria-expanded', 'false');
    await expect(rows(page).nth(1)).toHaveAttribute('data-status', 'error');
    await expect(rows(page).nth(1)).toContainText('QR status timed out');

    // «Сбои» оставляет только сбой: свёрнутых строк нет.
    await page.getByTestId('status-filter-error').click();
    await expect(rows(page)).toHaveCount(1);
    await expect(repeats(page)).toHaveCount(0);
  });

  test('повтор раскрывается и сворачивается с клавиатуры, раскрытым остаётся после возврата со страницы запроса', async ({ page }) => {
    await searchPolls(page);
    const first = repeats(page).first();
    await first.focus();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(rows(page)).toHaveCount(3 + 149);
    await expect(list(page).locator('li[data-nested]')).toHaveCount(149);

    // Стрелка вниз ведёт в первую строку повтора, она открывает свой запрос.
    await page.keyboard.press('ArrowDown');
    const opened = list(page).locator('li[data-nested]').first();
    await expect(opened.locator('[data-row-link]')).toBeFocused();
    const cid = await opened.getAttribute('data-cid');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('request-header')).toBeVisible();
    await page.getByRole('link', { name: 'К результатам' }).click();

    await expect(repeats(page).first()).toHaveAttribute('aria-expanded', 'true');
    const back = list(page).locator(`li[data-cid="${cid}"]`);
    await expect(back).toHaveAttribute('data-current', 'true');
    await expect(back.locator('[data-row-link]')).toBeFocused();

    await repeats(page).first().click();
    await expect(repeats(page).first()).toHaveAttribute('aria-expanded', 'false');
    await expect(rows(page)).toHaveCount(3);
  });
});

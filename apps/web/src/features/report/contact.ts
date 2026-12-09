// Контакт поддержки и признак отправки «Сообщить о проблеме»: один запрос на вкладку раз в пять минут. Его читают шапка
// (заранее, чтобы открытие меню запросов не отправляло), пункт меню, «О Threadline» и строка контакта в формах. Решение — в route.ts.
import type { SupportContact } from '@threadline/core/settings';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/lib/api.ts';

export function useSupportContact(enabled = true) {
  return useQuery({
    queryKey: ['support-contact'],
    queryFn: ({ signal }) => apiGet<SupportContact>('/api/support-contact', signal),
    staleTime: 5 * 60_000,
    retry: false,
    enabled,
  });
}

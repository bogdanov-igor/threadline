-- Отказ: третий итог рядом со сбоем и «не ошибкой» у правила ошибки и у правила итога. Прежние строки остаются законными.

alter table catalog_error drop constraint catalog_error_severity_check;
alter table catalog_error add constraint catalog_error_severity_check check (severity in ('error', 'decline', 'ok'));

alter table catalog_outcome_rule drop constraint catalog_outcome_rule_outcome_check;
alter table catalog_outcome_rule add constraint catalog_outcome_rule_outcome_check check (outcome in ('success', 'error', 'decline', 'pending', 'ignore'));

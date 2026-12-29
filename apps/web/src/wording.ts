import type { Condition } from '../../api/src/campaign-input';
import type { CompanyResult } from './api';

type MatchReason = CompanyResult['matchReasons'][number];
type UnknownCondition = CompanyResult['unknownConditions'][number];

// Conditions are data, so others can turn up. They show under their own name.
const labels = new Map([
  ['engineerCount', 'Mühendis sayısı'],
  ['hasJobPosting', 'Açık iş ilanı'],
]);
const label = ({ key }: Condition) => labels.get(key) ?? key;

const show = (value: string | number | boolean) =>
  typeof value === 'boolean'
    ? value
      ? 'var'
      : 'yok'
    : value.toLocaleString('tr-TR');

const wanted = ({ operator, value }: Condition) =>
  operator === 'gte' ? `en az ${show(value)}` : show(value);

export const describeCondition = (condition: Condition) =>
  `${label(condition)}: ${wanted(condition)} (${condition.required ? 'zorunlu' : 'isteğe bağlı'})`;

export function describeReason(reason: MatchReason) {
  if (reason.type !== 'condition') {
    return `${reason.type === 'city' ? 'Şehir' : 'Sektör'}: ${reason.value}`;
  }
  const { condition, value } = reason;
  const answer = `${label(condition)}: ${show(value)}`;
  return condition.operator === 'gte'
    ? `${answer} (${wanted(condition)})`
    : answer;
}

export const describeUnknown = ({ condition, values }: UnknownCondition) =>
  `${label(condition)}: ${
    values.length === 0
      ? 'bilinmiyor'
      : `kaynaklardaki bilgi net değil, ${values.map(show).join(', ')}`
  } (istenen: ${wanted(condition)})`;

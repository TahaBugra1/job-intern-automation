import type { Assessment, Condition } from '../../api/src/campaign-input';
import type { CompanyResult, Listing } from './api';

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

// Why one category of Overture is a better sign than the other: in its taxonomy the first one is
// a service, the second one only a kind of company office.
const CATEGORIES: Partial<Record<string, { title: string; sign: string }>> = {
  software_development: {
    title: 'Yazılım geliştirme',
    sign: 'Daha güçlü işaret: Overture şirketin işini yazılım geliştirme diye veriyor. Yine de yanlış olabilir.',
  },
  information_technology_company: {
    title: 'Genel bilişim şirketi',
    sign: 'Daha zayıf işaret: Overture yalnız bilişim şirketi diyor, ne iş yaptığını söylemiyor. Küçük bir örneklemde ilgisiz kayıtlar burada daha sıktı.',
  },
};
export const describeCategory = (category: string) =>
  CATEGORIES[category] ?? { title: category, sign: '' };

// In the order of the form. None of them says that anything is verified.
export const DECISIONS: Record<Assessment['decision'], string> = {
  suitable: 'Uygun',
  unsuitable: 'Uygun değil',
  undecided: 'Henüz belirsiz',
};

// An imported company only fits by what Overture says, so each reason tells what that is.
export function describeReason(reason: MatchReason, imported: boolean) {
  if (reason.type === 'city') {
    return `Şehir: ${reason.value}${imported ? ' (Overture adresine göre)' : ''}`;
  }
  if (reason.type === 'sector') {
    return reason.category
      ? `Sektör: ${reason.value} olabilir (Overture kategorisi: ${reason.category})`
      : `Sektör: ${reason.value}`;
  }
  const { condition, value } = reason;
  const answer = `${label(condition)}: ${show(value)}`;
  return condition.operator === 'gte'
    ? `${answer} (${wanted(condition)})`
    : answer;
}

// What the source of imported companies never tells. The conditions of the campaign already
// name some of it.
export const describeMissing = (conditions: UnknownCondition[]) =>
  [...labels]
    .filter(
      ([key]) => !conditions.some(({ condition }) => condition.key === key),
    )
    .map(([, name]) => `${name}: bilinmiyor`);

export const describeListing = (listing: Listing) => [
  `Sürüm: ${listing.release}`,
  `Veriyi sağlayan: ${listing.provider}`,
  `Lisans: ${listing.license ?? 'bilinmiyor'}`,
  `Sağlayana göre güncelleme: ${
    listing.updatedOn
      ? // Without the zone, a date without a time could move to the day before.
        new Date(listing.updatedOn).toLocaleDateString('tr-TR', {
          timeZone: 'UTC',
        })
      : 'bilinmiyor'
  }`,
  `Kayıt kimliği: ${listing.recordId} (şirket sicil numarası değil)`,
];

export const describeUnknown = ({ condition, values }: UnknownCondition) =>
  `${label(condition)}: ${
    values.length === 0
      ? 'bilinmiyor'
      : `kaynaklardaki bilgi net değil, ${values.map(show).join(', ')}`
  } (istenen: ${wanted(condition)})`;

import type { CompanyRecord } from './sample-company-source.js';

// Offices of one company are the same when their keys are equal. Keys are stored, so
// building them differently later would make old offices look new.
export function officeKey({
  city,
  address,
}: CompanyRecord['offices'][number]): string {
  return `${simplify(city)}|${simplify(address ?? '')}`;
}

export function simplify(text: string): string {
  return (
    text
      .toLowerCase()
      // Splits letters like ö and ş into the plain letter and its mark.
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      // The Turkish ı is a letter of its own, so it had no mark to remove.
      .replaceAll('ı', 'i')
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
      .trim()
  );
}

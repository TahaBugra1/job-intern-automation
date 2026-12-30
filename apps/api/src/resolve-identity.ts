import type { Company, SourceRecord } from './generated/prisma/client.js';
import type { CompanyRecord } from './sample-company-source.js';

type Identifier = NonNullable<CompanyRecord['identifier']>;
type StoredIdentity = Pick<Company, 'identifierScheme' | 'identifierValue'>;

export interface IdentityResolution {
  // Null asks for a new company.
  companyId: string | null;
  // The record came back with another identity than the one stored first.
  conflict: boolean;
  // The only identity that may be stored. Null when the source's is missing or blank.
  identifier: Identifier | null;
}

// Only an equal scheme and value identify a company; a similar name never does.
export function resolveIdentity(
  record: Pick<CompanyRecord, 'identifier'>,
  known: (StoredIdentity & Pick<SourceRecord, 'companyId'>) | null,
  companies: readonly (StoredIdentity & Pick<Company, 'id'>)[],
): IdentityResolution {
  const identifier = usable(record.identifier);
  if (known) {
    // The first link stays, even when another company has the new identity.
    return {
      companyId: known.companyId,
      conflict: identifier !== null && !hasIdentity(known, identifier),
      identifier,
    };
  }
  const company =
    identifier && companies.find((c) => hasIdentity(c, identifier));
  return { companyId: company?.id ?? null, conflict: false, identifier };
}

// A blank part would make unrelated companies look the same. Any other text stays as it
// is, because only a rule of the provider could say which differences do not matter.
function usable(identifier: Identifier | null): Identifier | null {
  return identifier?.scheme.trim() && identifier.value.trim()
    ? identifier
    : null;
}

function hasIdentity(
  stored: StoredIdentity,
  { scheme, value }: Identifier,
): boolean {
  return stored.identifierScheme === scheme && stored.identifierValue === value;
}

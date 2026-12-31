interface Company {
  id: string;
  name: string;
  website: string | null;
}

// Companies that name the same website may be one company, but only a person can tell. So
// they stay separate, and this returns the names of the others for the id of each.
export function findPossibleDuplicates(
  companies: readonly Company[],
): Map<string, string[]> {
  const byHost = new Map<string, Company[]>();
  for (const company of companies) {
    const host = URL.parse(company.website ?? '')?.host.replace(/^www\./, '');
    if (host) byHost.set(host, [...(byHost.get(host) ?? []), company]);
  }
  const duplicates = new Map<string, string[]>();
  for (const same of byHost.values()) {
    for (const { id } of same) {
      const others = same.filter((other) => other.id !== id);
      duplicates.set(
        id,
        others.map(({ name }) => name),
      );
    }
  }
  return duplicates;
}

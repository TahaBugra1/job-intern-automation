// Picks the matched companies that join the campaign. The limit counts only new ones.
export function selectNewResults(
  matched: ReadonlySet<string>,
  present: ReadonlySet<string>,
  limit: number,
) {
  const fresh = [...matched].filter((companyId) => !present.has(companyId));
  return {
    selected: fresh.slice(0, limit),
    alreadyPresent: matched.size - fresh.length,
    limitReached: fresh.length > limit,
  };
}

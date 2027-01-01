import {
  Fragment,
  type RefObject,
  useCallback,
  useEffect,
  useState,
} from 'react';
import {
  type Campaign,
  type CompanyList,
  getResults,
  getShortlist,
  saveShortlist,
  type SearchSummary,
  startSearch,
} from './api';
import { ResultCard } from './result-card';
import { useRequest } from './use-request';
import { describeCategory, describeCondition } from './wording';

interface Props {
  campaign: Campaign;
  // While a new campaign is being created. The user was asked about unsaved changes
  // before that, so none may be added until the new campaign opens.
  locked: boolean;
  // Kept up to date here, so that the page can ask before it opens another campaign.
  unsavedRef: RefObject<boolean>;
}

export function CampaignView({ campaign, locked, unsavedRef }: Props) {
  const { id } = campaign;
  const imported = campaign.source === 'overture';
  const [found, setFound] = useState<SearchSummary>();
  const [results, setResults] = useState<CompanyList>();
  const [shortlist, setShortlist] = useState<CompanyList>();
  // The selection as the user has changed it. Until then it follows the saved list.
  const [draft, setDraft] = useState<ReadonlySet<string>>();
  const { run: runLoading, ...loading } = useRequest('Sonuçlar yüklenemedi.');
  const searching = useRequest('Arama tamamlanamadı.');
  const saving = useRequest('Kısa liste kaydedilemedi.');
  // One request at a time, so that no late answer replaces a newer one.
  const busy = locked || loading.pending || searching.pending || saving.pending;

  const load = useCallback(
    () =>
      runLoading(async () => {
        const [all, saved] = await Promise.all([
          getResults(id),
          getShortlist(id),
        ]);
        setResults(all);
        setShortlist(saved);
      }),
    [id, runLoading],
  );
  useEffect(() => void load(), [load]);

  const search = async () => {
    setFound(undefined);
    const done = await searching.run(async () =>
      setFound(await startSearch(id)),
    );
    if (done) await load();
  };

  const savedIds = new Set(shortlist?.results.map(({ company }) => company.id));
  const selected = draft ?? savedIds;
  const unsaved = selected.symmetricDifference(savedIds).size > 0;
  useEffect(() => {
    unsavedRef.current = unsaved;
  }, [unsavedRef, unsaved]);
  // Makes the browser ask, in its own words, before it closes or reloads the page.
  useEffect(() => {
    if (!unsaved) return;
    const cancel = (event: Event) => event.preventDefault();
    window.addEventListener('beforeunload', cancel);
    return () => window.removeEventListener('beforeunload', cancel);
  }, [unsaved]);

  // The API lists one category after the other. The sample companies have none.
  const groups = [
    ...Map.groupBy(
      results?.results ?? [],
      ({ sources }) =>
        sources.find(({ listing }) => listing)?.listing?.category ?? '',
    ),
  ];

  const toggle = (companyId: string) =>
    setDraft(selected.symmetricDifference(new Set([companyId])));
  const save = () =>
    saving.run(async () => {
      setShortlist(await saveShortlist(id, [...selected]));
      setDraft(undefined);
    });

  return (
    <>
      <section>
        <h2>{campaign.name}</h2>
        <p>
          {[
            campaign.cities.join(', '),
            campaign.sectors.join(', '),
            ...campaign.conditions.map(describeCondition),
            `bir aramada en fazla ${campaign.resultLimit} yeni şirket`,
          ].join(' · ')}
        </p>
        <button onClick={() => void search()} disabled={busy}>
          {searching.pending
            ? 'Aranıyor…'
            : imported
              ? 'Şirket adaylarında ara'
              : 'Örnek şirketlerde ara'}
        </button>
        {searching.error && <p role="alert">{searching.error}</p>}
        {found && (
          <output>
            {`${found.matchedTotal} ${imported ? 'şirket adayı' : 'uygun şirket'} bulundu, ${found.added} yeni sonuç eklendi.`}
            {found.limitReached &&
              ` Bir aramada en fazla ${found.limit} yeni şirket eklenir. Kalanlar için yeniden ara.`}
          </output>
        )}
      </section>

      {loading.error && (
        <p role="alert">
          {loading.error}{' '}
          <button onClick={() => void load()}>Yeniden dene</button>
        </p>
      )}
      {!results && !loading.error && <output>Sonuçlar yükleniyor…</output>}
      {results && shortlist && (
        <div className="columns">
          <section>
            <h2>{results.total} sonuç</h2>
            {imported && (
              <ul>
                {groups.map(([category, { length }]) => (
                  <li key={category}>
                    <a href={`#${category}`}>
                      {describeCategory(category).title}: {length} aday
                    </a>
                    . {describeCategory(category).sign}
                  </li>
                ))}
              </ul>
            )}
            {groups.map(([category, companies]) => (
              <Fragment key={category}>
                {category && (
                  <h2 id={category}>{describeCategory(category).title}</h2>
                )}
                {companies.map((result) => (
                  <ResultCard
                    key={result.company.id}
                    result={result}
                    selected={selected.has(result.company.id)}
                    disabled={busy}
                    onToggle={() => toggle(result.company.id)}
                  />
                ))}
              </Fragment>
            ))}
          </section>
          <aside aria-labelledby="shortlist">
            <h2 id="shortlist">Kısa liste</h2>
            {shortlist.total === 0 ? (
              <p>Kayıtlı şirket yok.</p>
            ) : (
              <ul>
                {shortlist.results.map(({ company, offices }) => (
                  <li key={company.id}>
                    {company.name}{' '}
                    <small>{offices.map(({ city }) => city).join(', ')}</small>
                  </li>
                ))}
              </ul>
            )}
            {unsaved && <output>Kaydedilmemiş değişiklik var.</output>}
            <p>
              Kaydetmek listenin tamamını değiştirir. Eski açık bir sekmeden
              kaydedilirse daha yeni seçimler silinir. Emin değilsen önce
              sayfayı yenile.
            </p>
            <button onClick={() => void save()} disabled={busy}>
              {saving.pending
                ? 'Kaydediliyor…'
                : `Kısa listeyi kaydet (${selected.size} şirket)`}
            </button>
            {saving.error && <p role="alert">{saving.error}</p>}
          </aside>
        </div>
      )}
    </>
  );
}

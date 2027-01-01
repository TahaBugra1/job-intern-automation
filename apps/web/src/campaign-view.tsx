import {
  Fragment,
  type RefObject,
  useCallback,
  useEffect,
  useState,
} from 'react';
import type { Assessment } from '../../api/src/campaign-input';
import {
  type Campaign,
  type CompanyList,
  type CompanyResult,
  getResults,
  getShortlist,
  saveAssessment,
  saveShortlist,
  type SearchSummary,
  startSearch,
} from './api';
import { AssessmentForm } from './assessment-form';
import { ResultCard } from './result-card';
import { useRequest } from './use-request';
import { DECISIONS, describeCategory, describeCondition } from './wording';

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
  // Companies whose assessment the user has changed but not saved.
  const [typed, setTyped] = useState<ReadonlySet<string>>(new Set());
  // The company whose assessment was sent last.
  const [assessedId, setAssessedId] = useState<string>();
  const { run: runLoading, ...loading } = useRequest('Sonuçlar yüklenemedi.');
  const searching = useRequest('Arama tamamlanamadı.');
  const saving = useRequest('Kısa liste kaydedilemedi.');
  const assessing = useRequest('Değerlendirme kaydedilemedi.');
  // One request at a time, so that no late answer replaces a newer one.
  const busy =
    locked ||
    loading.pending ||
    searching.pending ||
    saving.pending ||
    assessing.pending;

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
  const listChanged = selected.symmetricDifference(savedIds).size > 0;
  const unsaved = listChanged || typed.size > 0;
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
  const save = () => {
    // A company that leaves the list loses its form, and what was typed there.
    const question =
      'Kısa listeden çıkardığın bir adayın değerlendirmesini kaydetmedin. Devam edersen yazdıkların kaybolur. Kısa listeyi yine de kaydetmek istiyor musun?';
    if (!typed.isSubsetOf(selected) && !confirm(question)) return;
    void saving.run(async () => {
      setShortlist(await saveShortlist(id, [...selected]));
      setDraft(undefined);
      setTyped(typed.intersection(selected));
    });
  };

  const assess = async (companyId: string, assessment: Assessment) => {
    setAssessedId(companyId);
    const done = await assessing.run(async () => {
      await saveAssessment(id, companyId, assessment);
      setTyped(typed.difference(new Set([companyId])));
    });
    if (done) await load();
  };
  const formFor = ({ company, assessment }: CompanyResult) =>
    imported &&
    savedIds.has(company.id) && (
      <AssessmentForm
        // Closes the form once the assessment is saved.
        key={assessment?.reviewedAt}
        last={assessment}
        disabled={busy}
        request={company.id === assessedId ? assessing : undefined}
        // Keeps the same set after the first change, so that typing does not render all
        // the cards again.
        onChange={() =>
          setTyped((before) =>
            before.has(company.id) ? before : new Set([...before, company.id]),
          )
        }
        onSubmit={(input) => void assess(company.id, input)}
      />
    );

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
                  >
                    {formFor(result)}
                  </ResultCard>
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
                {shortlist.results.map(({ company, offices, assessment }) => (
                  <li key={company.id}>
                    {imported ? (
                      <a href={`#${company.id}`}>{company.name}</a>
                    ) : (
                      company.name
                    )}{' '}
                    <small>{offices.map(({ city }) => city).join(', ')}</small>
                    {assessment && (
                      <div>
                        Kullanıcı değerlendirmesi:{' '}
                        {DECISIONS[assessment.decision]}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {listChanged && <output>Kaydedilmemiş değişiklik var.</output>}
            {imported && (
              <p>Kaydettiğin her adayı kendi kartında değerlendirebilirsin.</p>
            )}
            <p>
              Kaydetmek listenin tamamını değiştirir. Eski açık bir sekmeden
              kaydedilirse daha yeni seçimler silinir. Emin değilsen önce
              sayfayı yenile.
            </p>
            <button onClick={save} disabled={busy}>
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

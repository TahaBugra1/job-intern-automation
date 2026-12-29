import { useCallback, useEffect, useRef, useState } from 'react';
import { type Campaign, getCampaigns } from './api';
import { CampaignForm } from './campaign-form';
import { CampaignView } from './campaign-view';
import { useRequest } from './use-request';

// So that a reopened page shows the same campaign and its shortlist.
const LAST_CAMPAIGN = 'last-campaign';

export function App() {
  const [campaigns, setCampaigns] = useState<Campaign[]>();
  const [chosenId, setChosenId] = useState(
    () => localStorage.getItem(LAST_CAMPAIGN) ?? undefined,
  );
  // Whether the open campaign has changes in its shortlist that are not saved. A ref,
  // because a new campaign opens later, when its answer arrives.
  const unsavedRef = useRef(false);
  const { error, run } = useRequest('Kampanyalar yüklenemedi.');

  const load = useCallback(
    () =>
      run(async () => {
        const loaded = await getCampaigns();
        setCampaigns(loaded);
        // The last campaign may be gone. Then the newest one opens.
        setChosenId(
          (last) => (loaded.find(({ id }) => id === last) ?? loaded[0])?.id,
        );
      }),
    [run],
  );
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (chosenId) localStorage.setItem(LAST_CAMPAIGN, chosenId);
  }, [chosenId]);

  const choose = (id: string) => {
    const stay =
      unsavedRef.current &&
      !confirm(
        'Kısa listede kaydedilmemiş değişiklik var. Başka kampanyaya geçersen kaybolur. Yine de geçmek istiyor musun?',
      );
    if (!stay) setChosenId(id);
  };
  const campaign = campaigns?.find(({ id }) => id === chosenId);

  return (
    <>
      <header>
        <h1>Başvuru asistanı</h1>
      </header>
      <p className="notice">
        <strong>Örnek veri, canlı kaynak değil.</strong> Şirketler uydurmadır,
        kaynak bağlantıları gerçek bir siteye gitmez.
      </p>
      <main>
        {error && (
          <p role="alert">
            {error} <button onClick={() => void load()}>Yeniden dene</button>
          </p>
        )}
        {!campaigns && !error && <output>Kampanyalar yükleniyor…</output>}
        {campaigns && (
          <section>
            {campaign && (
              <label>
                Kampanya
                <select
                  value={campaign.id}
                  onChange={(event) => choose(event.target.value)}
                >
                  {campaigns.map(({ id, name, cities }) => (
                    <option key={id} value={id}>
                      {name} ({cities.join(', ')})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {/* The key empties and closes the form after a campaign was created. */}
            <CampaignForm
              key={campaigns.length}
              open={!campaign}
              onCreated={(created) => {
                setCampaigns([created, ...campaigns]);
                choose(created.id);
              }}
            />
          </section>
        )}
        {/* The key drops everything that belongs to the campaign shown before. */}
        {campaign && (
          <CampaignView
            key={campaign.id}
            campaign={campaign}
            unsavedRef={unsavedRef}
          />
        )}
      </main>
    </>
  );
}

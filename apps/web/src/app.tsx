import { useCallback, useEffect, useRef, useState } from 'react';
import type { CreateCampaign } from '../../api/src/campaign-input';
import { type Campaign, createCampaign, getCampaigns } from './api';
import { CampaignForm } from './campaign-form';
import { CampaignView } from './campaign-view';
import { OvertureAttribution } from './overture-attribution';
import { useRequest } from './use-request';

// So that a reopened page shows the same campaign and its shortlist.
const LAST_CAMPAIGN = 'last-campaign';

export function App() {
  const [campaigns, setCampaigns] = useState<Campaign[]>();
  const [chosenId, setChosenId] = useState(
    () => localStorage.getItem(LAST_CAMPAIGN) ?? undefined,
  );
  // Whether the open campaign has changes in its shortlist that are not saved. A ref,
  // because it is only read when the user does something.
  const unsavedRef = useRef(false);
  const { error, run } = useRequest('Kampanyalar yüklenemedi.');
  const creating = useRequest('Kampanya oluşturulamadı.');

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

  // Opening another campaign drops the changes that are not saved in this one.
  const mayDropChanges = (question: string) =>
    !unsavedRef.current ||
    confirm(`Kısa listede kaydedilmemiş değişiklik var. ${question}`);

  const choose = (id: string) => {
    const agreed = mayDropChanges(
      'Başka kampanyaya geçersen kaybolur. Yine de geçmek istiyor musun?',
    );
    if (agreed) setChosenId(id);
  };
  const create = (input: CreateCampaign) => {
    const agreed = mayDropChanges(
      'Yeni kampanya oluşturursan kaybolur. Yine de oluşturmak istiyor musun?',
    );
    if (!agreed) return;
    void creating.run(async () => {
      const created = await createCampaign(input);
      setCampaigns((before = []) => [created, ...before]);
      setChosenId(created.id);
    });
  };
  const campaign = campaigns?.find(({ id }) => id === chosenId);
  const imported = campaign?.source === 'overture';

  return (
    <>
      <header>
        <h1>Başvuru asistanı</h1>
      </header>
      {imported ? (
        <p className="notice">
          <strong>Gerçek kayıtlar, doğrulanmış bilgi değil.</strong> Şirket
          adayları Overture Places verisinden gelir. Başvurmadan önce bilgileri
          kendin kontrol et.
        </p>
      ) : (
        <p className="notice">
          <strong>Örnek veri, canlı kaynak değil.</strong> Şirketler uydurmadır,
          kaynak bağlantıları gerçek bir siteye gitmez.
        </p>
      )}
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
              pending={creating.pending}
              error={creating.error}
              onSubmit={create}
            />
          </section>
        )}
        {/* The key drops everything that belongs to the campaign shown before. */}
        {campaign && (
          <CampaignView
            key={campaign.id}
            campaign={campaign}
            locked={creating.pending}
            unsavedRef={unsavedRef}
          />
        )}
      </main>
      {imported && <OvertureAttribution />}
    </>
  );
}

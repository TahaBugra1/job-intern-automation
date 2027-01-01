import { type SubmitEvent, useState } from 'react';
import type { Condition, CreateCampaign } from '../../api/src/campaign-input';
import type { Campaign } from './api';

interface Props {
  open: boolean;
  pending: boolean;
  error?: string;
  onSubmit: (input: CreateCampaign) => void;
}

export function CampaignForm({ open, pending, error, onSubmit }: Props) {
  const [source, setSource] = useState<Campaign['source']>('sample');
  const imported = source === 'overture';
  // The API refuses anything else for this source.
  const only = (value: string) =>
    imported && { defaultValue: value, readOnly: true };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit(readForm(new FormData(event.currentTarget)));
  };

  // The browser checks the fields before it submits, and the API checks them again.
  return (
    <details open={open}>
      <summary>Yeni kampanya</summary>
      <form onSubmit={submit}>
        <label>
          Kampanya adı
          <input
            name="name"
            required
            pattern=".*\S.*"
            title="Kampanyaya bir ad ver."
          />
        </label>
        <label>
          Kaynak
          <select
            name="source"
            value={source}
            onChange={(event) =>
              setSource(event.target.value as Campaign['source'])
            }
          >
            <option value="sample">Örnek veri (uydurma şirketler)</option>
            <option value="overture">
              Overture Places (doğrulanmamış adaylar)
            </option>
          </select>
        </label>
        {imported && (
          <p>
            Bu kaynaktaki kayıtlar doğrulanmamış şirket veya yer adaylarıdır.
            Şimdilik yalnız Ankara’da, yazılım veya bilişim kategorisindekiler
            var. İlk aramadan önce README’deki içe aktarma komutunu çalıştır.
          </p>
        )}
        {/* The keys empty the fields when another source is chosen. */}
        <label>
          Şehirler (virgülle ayır)
          <input
            key={source}
            name="cities"
            required
            pattern=".*[^,\s].*"
            title="En az bir şehir yaz."
            placeholder="İstanbul, Ankara"
            {...only('Ankara')}
          />
        </label>
        <label>
          Sektörler (virgülle ayır)
          <input
            key={source}
            name="sectors"
            required
            pattern=".*[^,\s].*"
            title="En az bir sektör yaz."
            placeholder="Yazılım"
            {...only('Yazılım')}
          />
        </label>
        <label>
          Bir aramada en fazla yeni şirket
          <input
            name="resultLimit"
            type="number"
            required
            min={1}
            max={100}
            defaultValue={25}
          />
        </label>
        <fieldset>
          <legend>Koşullar (isteğe bağlı)</legend>
          <div>
            <label>
              En az mühendis sayısı
              <input name="engineerCount" type="number" min={0} />
            </label>
            <label>
              <input
                name="engineerCountRequired"
                type="checkbox"
                aria-label="Mühendis sayısı zorunlu"
              />
              Zorunlu
            </label>
          </div>
          <div>
            <label>
              Açık iş ilanı
              <select name="hasJobPosting">
                <option value="">Fark etmez</option>
                <option value="true">Var</option>
                <option value="false">Yok</option>
              </select>
            </label>
            <label>
              <input
                name="hasJobPostingRequired"
                type="checkbox"
                aria-label="Açık iş ilanı zorunlu"
              />
              Zorunlu
            </label>
          </div>
          <p>
            Zorunlu koşulu sağlamayan şirket elenir. Bilgi eksikse elenmez,
            “Doğrulama gerekli” görünür.
          </p>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button disabled={pending}>
          {pending ? 'Oluşturuluyor…' : 'Kampanyayı oluştur'}
        </button>
      </form>
    </details>
  );
}

function readForm(form: FormData): CreateCampaign {
  const text = (name: string) => form.get(name) as string;
  const list = (name: string) =>
    text(name)
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);

  const conditions: Condition[] = [];
  if (text('engineerCount')) {
    conditions.push({
      key: 'engineerCount',
      operator: 'gte',
      value: Number(text('engineerCount')),
      required: form.has('engineerCountRequired'),
    });
  }
  if (text('hasJobPosting')) {
    conditions.push({
      key: 'hasJobPosting',
      operator: 'eq',
      value: text('hasJobPosting') === 'true',
      required: form.has('hasJobPostingRequired'),
    });
  }
  return {
    name: text('name'),
    cities: list('cities'),
    sectors: list('sectors'),
    conditions,
    resultLimit: Number(text('resultLimit')),
    source: text('source') as Campaign['source'],
  };
}

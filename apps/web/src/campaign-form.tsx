import type { SubmitEvent } from 'react';
import type { Condition, CreateCampaign } from '../../api/src/campaign-input';
import { type Campaign, createCampaign } from './api';
import { useRequest } from './use-request';

interface Props {
  open: boolean;
  onCreated: (campaign: Campaign) => void;
}

export function CampaignForm({ open, onCreated }: Props) {
  const { pending, error, run } = useRequest('Kampanya oluşturulamadı.');

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = readForm(new FormData(event.currentTarget));
    void run(async () => onCreated(await createCampaign(input)));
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
          Şehirler (virgülle ayır)
          <input
            name="cities"
            required
            pattern=".*[^,\s].*"
            title="En az bir şehir yaz."
            placeholder="İstanbul, Ankara"
          />
        </label>
        <label>
          Sektörler (virgülle ayır)
          <input
            name="sectors"
            required
            pattern=".*[^,\s].*"
            title="En az bir sektör yaz."
            placeholder="Yazılım"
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
  };
}

import type { SubmitEvent } from 'react';
import type { Assessment } from '../../api/src/campaign-input';
import { DECISIONS } from './wording';

interface Props {
  last?: Assessment;
  disabled: boolean;
  // The last request that this form has sent.
  request?: { pending: boolean; error?: string };
  onChange: () => void;
  onSubmit: (assessment: Assessment) => void;
}

export function AssessmentForm({
  last,
  disabled,
  request,
  onChange,
  onSubmit,
}: Props) {
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSubmit({
      decision: form.get('decision') as Assessment['decision'],
      evidenceUrl: form.get('evidenceUrl') as string,
      note: form.get('note') as string,
    });
  };

  // The browser checks the fields before it submits, and the API checks them again.
  return (
    <details>
      <summary>
        {last ? 'Değerlendirmeyi değiştir' : 'Adayı değerlendir'}
      </summary>
      <form onChange={onChange} onSubmit={submit}>
        <label>
          Karar
          <select
            name="decision"
            required
            defaultValue={last?.decision}
            disabled={disabled}
          >
            <option value="">Seç…</option>
            {Object.entries(DECISIONS).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kararın dayandığı sayfanın adresi
          <input
            name="evidenceUrl"
            type="url"
            required
            placeholder="https://"
            defaultValue={last?.evidenceUrl}
            disabled={disabled}
          />
        </label>
        <label>
          Kısa not
          <textarea
            name="note"
            required
            maxLength={500}
            rows={3}
            defaultValue={last?.note}
            disabled={disabled}
          />
        </label>
        <p>
          Senin kararın olarak kaydedilir. Uygulama bu sayfayı açmaz ve hiçbir
          bilgiyi doğrulamaz.
        </p>
        {request?.error && <p role="alert">{request.error}</p>}
        <button disabled={disabled}>
          {request?.pending ? 'Kaydediliyor…' : 'Değerlendirmeyi kaydet'}
        </button>
      </form>
    </details>
  );
}

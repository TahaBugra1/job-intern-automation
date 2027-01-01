import { type SubmitEvent, useState } from 'react';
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
  const [decision, setDecision] = useState<string>(last?.decision ?? '');
  // The user may have found no page at all.
  const needsPage = decision !== 'undecided';
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => (form.get(name) as string).trim() || null;
    onSubmit({
      decision: form.get('decision') as Assessment['decision'],
      evidenceUrl: text('evidenceUrl'),
      note: text('note'),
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
            value={decision}
            onChange={(event) => setDecision(event.target.value)}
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
          Kararın dayandığı sayfanın adresi{!needsPage && ' (isteğe bağlı)'}
          <input
            name="evidenceUrl"
            type="url"
            required={needsPage}
            placeholder="https://"
            defaultValue={last?.evidenceUrl ?? ''}
            disabled={disabled}
          />
        </label>
        <label>
          Kısa not (isteğe bağlı)
          <textarea
            name="note"
            maxLength={500}
            rows={3}
            defaultValue={last?.note ?? ''}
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

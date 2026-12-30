import type { ReactNode } from 'react';
import type { CompanyResult } from './api';
import { describeReason, describeUnknown } from './wording';

interface Props {
  result: CompanyResult;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}

export function ResultCard({ result, selected, disabled, onToggle }: Props) {
  const { company, offices, sources, matchReasons, unknownConditions } = result;
  const unknown = (required: boolean) =>
    unknownConditions
      .filter(({ condition }) => condition.required === required)
      .map(describeUnknown);
  const toVerify = [
    !result.identityKnown && 'Kaynaklarda şirket kimliği yok.',
    result.identityConflict && 'Bir kaynak farklı bir kimlik bildirdi.',
    ...unknown(true),
  ].filter(Boolean);

  return (
    <article aria-label={company.name}>
      <h3>
        <label>
          <input
            type="checkbox"
            checked={selected}
            disabled={disabled}
            onChange={onToggle}
          />
          {company.name}
        </label>
      </h3>
      {result.verificationRequired && (
        <div className="verify">
          <strong>Doğrulama gerekli</strong>
          <List items={toVerify} />
        </div>
      )}
      <dl>
        <Fact
          title="Eşleşme nedenleri"
          items={matchReasons.map(describeReason)}
        />
        <Fact title="Bilinmeyen koşullar" items={unknown(false)} />
        <Fact
          title="Ofisler"
          items={offices.map(({ city, address }) =>
            address ? `${city}, ${address}` : city,
          )}
        />
        <Fact
          title="Kaynaklar"
          items={sources.map(({ source, url, checkedAt }) => (
            <>
              {/* The address comes from the source, so it may be anything. */}
              {/^https?:/i.test(url) ? (
                <a href={url} target="_blank" rel="noreferrer">
                  {source}
                </a>
              ) : (
                `${source} (${url})`
              )}
              , kontrol:{' '}
              <time dateTime={checkedAt}>
                {new Date(checkedAt).toLocaleDateString('tr-TR')}
              </time>
            </>
          ))}
        />
      </dl>
    </article>
  );
}

function Fact({ title, items }: { title: string; items: ReactNode[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <dt>{title}</dt>
      <dd>
        <List items={items} />
      </dd>
    </div>
  );
}

function List({ items }: { items: ReactNode[] }) {
  return (
    <ul>
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

import type { ReactNode } from 'react';
import type { CompanyResult } from './api';
import {
  DECISIONS,
  describeListing,
  describeMissing,
  describeReason,
  describeUnknown,
} from './wording';

interface Props {
  result: CompanyResult;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
  // Below everything that is known about the company.
  children?: ReactNode;
}

export function ResultCard({
  result,
  selected,
  disabled,
  onToggle,
  children,
}: Props) {
  const { company, offices, sources, matchReasons, unknownConditions } = result;
  const { assessment } = result;
  const unknown = (required: boolean) =>
    unknownConditions
      .filter(({ condition }) => condition.required === required)
      .map(describeUnknown);
  const sectorIsGuessed = matchReasons.some(
    (reason) => reason.type === 'sector' && reason.category,
  );
  const toVerify = [
    !result.identityKnown && 'Kaynaklarda şirket kimliği yok.',
    sectorIsGuessed &&
      'Sektör doğrulanmadı, yalnız Overture’ın kategorisine dayanıyor.',
    result.identityConflict && 'Bir kaynak farklı bir kimlik bildirdi.',
    result.possibleDuplicates.length > 0 &&
      `Olası tekrar, aynı site adayı: ${result.possibleDuplicates.join(', ')}`,
    ...unknown(true),
  ].filter(Boolean);
  // At most one, because imported companies are never merged.
  const listing = sources.find((source) => source.listing)?.listing;

  return (
    <article id={company.id} aria-label={company.name}>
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
          items={matchReasons.map((reason) =>
            describeReason(reason, listing !== undefined),
          )}
        />
        <Fact title="Bilinmeyen koşullar" items={unknown(false)} />
        {listing && (
          <Fact
            title="Eksik bilgiler"
            items={describeMissing(unknownConditions)}
          />
        )}
        <Fact
          title="Ofisler"
          items={offices.map(({ city, address }) =>
            [city, address ?? (listing && 'adres bilinmiyor')]
              .filter(Boolean)
              .join(', '),
          )}
        />
        {listing && (
          <Fact
            title="Doğrulanmamış site adayı"
            items={[
              listing.website ? (
                <WebLink url={listing.website} />
              ) : (
                'bilinmiyor'
              ),
            ]}
          />
        )}
        <Fact
          title="Kaynaklar"
          items={sources.map(({ source, url, checkedAt }) => (
            <>
              <WebLink
                url={url}
                name={source === 'overture' ? 'Overture Places' : source}
              />
              , {listing ? 'içe aktarma' : 'kontrol'}:{' '}
              <time dateTime={checkedAt}>
                {new Date(checkedAt).toLocaleDateString('tr-TR')}
              </time>
            </>
          ))}
        />
        {listing && (
          <Fact title="Kaynak kaydı" items={describeListing(listing)} />
        )}
        {assessment && (
          <Fact
            title="Kullanıcı değerlendirmesi"
            items={[
              `Karar: ${DECISIONS[assessment.decision]}`,
              <>
                Dayanak:{' '}
                {assessment.evidenceUrl ? (
                  <WebLink url={assessment.evidenceUrl} />
                ) : (
                  'belirtilmedi'
                )}
              </>,
              assessment.note && `Not: ${assessment.note}`,
              <>
                İnceleme:{' '}
                <time dateTime={assessment.reviewedAt}>
                  {new Date(assessment.reviewedAt).toLocaleString('tr-TR')}
                </time>
              </>,
            ].filter(Boolean)}
          />
        )}
      </dl>
      {children}
    </article>
  );
}

// The address comes from a source or from the user, so it may be anything.
function WebLink({ url, name }: { url: string; name?: string }) {
  if (!/^https?:/i.test(url)) return name ? `${name} (${url})` : url;
  return (
    <a href={url} target="_blank" rel="noreferrer">
      {name ?? url}
    </a>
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

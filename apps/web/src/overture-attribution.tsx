const link = (address: string, name: string) => (
  <a href={address} target="_blank" rel="noreferrer">
    {name}
  </a>
);
const cdla = link('https://cdla.dev/permissive-2-0/', 'CDLA Permissive 2.0');

// Overture's own words for the sources of its companies in Ankara, from
// https://docs.overturemaps.org/attribution/
export function OvertureAttribution() {
  return (
    <footer>
      <h2>Veri kaynağı ve lisanslar</h2>
      <p>
        {link('https://overturemaps.org/', 'Overture Maps Foundation')},
        overturemaps.org. Kayıtlar bu uygulama için seçildi, kısaltıldı ve
        yeniden düzenlendi.
      </p>
      <p>Data from Meta. Available under {cdla}.</p>
      <p>Data from Microsoft. Available under {cdla}.</p>
      <p>
        Data from Foursquare. Copyright 2024 Foursquare Labs, Inc. All rights
        reserved. Available under{' '}
        {link('https://www.apache.org/licenses/LICENSE-2.0', 'Apache 2.0')}.
        Foursquare data was transformed to the Overture schema. Changed:
        2026-03-18.{' '}
        {link(
          'https://opensource.foursquare.com/places-notice-txt/',
          'NOTICE.txt',
        )}
        .
      </p>
    </footer>
  );
}

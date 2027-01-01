import type { Assessment, CreateCampaign } from '../../api/src/campaign-input';
import type { Match } from '../../api/src/evaluate-match';
import type { CompanyRecord } from '../../api/src/sample-company-source';

export interface Campaign extends CreateCampaign {
  id: string;
  resultLimit: number;
  source: NonNullable<CreateCampaign['source']>;
}

// Only imported companies have one.
export type Listing = NonNullable<CompanyRecord['listing']> & {
  recordId: string;
};

export interface CompanyResult extends Match {
  company: { id: string; name: string; sector: string };
  offices: { city: string; address: string | null }[];
  sources: {
    source: string;
    url: string;
    checkedAt: string;
    listing?: Listing;
  }[];
  identityKnown: boolean;
  identityConflict: boolean;
  // Names of others in the campaign with the same website.
  possibleDuplicates: string[];
  // By the user, for this campaign. Only imported companies can have one.
  assessment?: Assessment & { reviewedAt: string };
}

export interface CompanyList {
  total: number;
  results: CompanyResult[];
}

export interface SearchSummary {
  matchedTotal: number;
  added: number;
  limit: number;
  limitReached: boolean;
}

async function send<T>(method: string, path = '', body?: object): Promise<T> {
  const response = await fetch(`/api/campaigns${path}`, {
    method,
    // The API refuses a POST without it, even an empty one.
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  }).catch(() => null);
  // The API always answers with JSON. While it is down, the development proxy sends an
  // empty answer instead.
  const answer = await response?.json().catch(() => null);
  if (!response || !answer) {
    throw new Error('API yanıt vermiyor. Çalıştığını kontrol et.');
  }
  if (!response.ok) {
    const message = [answer.message].flat().join(', ');
    throw new Error(`Sunucunun yanıtı: ${message} (${response.status})`);
  }
  return answer;
}

export const getCampaigns = () => send<Campaign[]>('GET');
export const createCampaign = (input: CreateCampaign) =>
  send<Campaign>('POST', '', input);
export const startSearch = (id: string) =>
  send<SearchSummary>('POST', `/${id}/searches`);
export const getResults = (id: string) =>
  send<CompanyList>('GET', `/${id}/results`);
export const getShortlist = (id: string) =>
  send<CompanyList>('GET', `/${id}/shortlist`);
export const saveShortlist = (id: string, companyIds: string[]) =>
  send<CompanyList>('PUT', `/${id}/shortlist`, { companyIds });
export const saveAssessment = (
  id: string,
  companyId: string,
  assessment: Assessment,
) => send('PUT', `/${id}/shortlist/${companyId}/assessment`, assessment);

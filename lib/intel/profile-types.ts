export const ACTIVE_PROFILE_KEY = 'ted-intel-active-profile';

export type ContractNature = 'all' | 'services' | 'supplies' | 'works';
export type DigestChoice = 'bid' | 'watch' | 'skip';

export type ProfileCategory = {
  label: string;
  keywords: string[];
  cpvHints?: string[];
};

export type ProfileOverride = {
  category?: string;
  relevant?: boolean;
};

export type MarketProfile = {
  id: string;
  name: string;
  cpvCodes: string[];
  includeTerms: string[];
  excludeTerms: string[];
  countries: string[];
  dateFromYears: number;
  contractNature: ContractNature;
  minValue: number | null;
  maxValue: number | null;
  categories: ProfileCategory[];
  overrides: Record<string, ProfileOverride>;
  ignoredSuggestions: string[];
  digestChoices: Record<string, DigestChoice>;
  lastRunId: number | null;
  lastRunAt: string | null;
  lastDigestAt: string | null;
};

export const SAP_PROFILE_ID = 'sap-services-germany';

export const SAP_PROFILE: MarketProfile = {
  id: SAP_PROFILE_ID,
  name: 'SAP services, Germany',
  cpvCodes: ['72*'],
  includeTerms: ['SAP', 'S/4HANA'],
  excludeTerms: [],
  countries: ['DEU'],
  dateFromYears: 3,
  contractNature: 'services',
  minValue: null,
  maxValue: null,
  categories: [
    {
      label: 'implementation',
      keywords: ['implementierung', 'implementation', 'migration', 's/4-conversion', 's/4 conversion', 'einführung', 'einfuehrung', 'rollout']
    },
    {
      label: 'application_support',
      keywords: ['anwendungssupport', 'application support', 'sap betrieb', 'sap-betrieb', 'unterstützung', 'unterstuetzung', 'system operation', 'basisadministration']
    },
    {
      label: 'licence_maintenance',
      keywords: ['lizenz', 'lizenzen', 'licence', 'license', 'softwarepflege', 'wartungsvertrag']
    },
    {
      label: 'cloud',
      keywords: ['cloud', 'hosting', 'rechenzentrum', 'private-cloud', 'public-cloud']
    },
    {
      label: 'training_consulting',
      keywords: ['schulung', 'schulungen', 'training', 'workshop', 'coaching']
    },
    { label: 'unclear', keywords: [] }
  ],
  overrides: {},
  ignoredSuggestions: [],
  digestChoices: {},
  lastRunId: null,
  lastRunAt: null,
  lastDigestAt: null
};

export function lotKey(publicationNumber: string, lotId: string | null | undefined): string {
  return `${publicationNumber}|${lotId ?? ''}`;
}

export function isEightDigitCpv(value: string): boolean {
  return /^\d{8}$/.test(value.trim());
}

export function isProfileCpv(value: string): boolean {
  return /^\d{2,8}\*?$/.test(value.trim());
}

const STOPWORDS = new Set(
  'the and for with from that this von und der die das ein eine fuer für mit auf den dem des im in zu zur vom oder bei aus nach ueber über sowie nicht sind ist wird werden los lot eines einer sich zum'.split(
    ' '
  )
);

export function tokens(text: string): string[] {
  const normalised = text.toLowerCase().replace(/\//g, '');
  const found = normalised.match(/[a-z0-9äöüß][a-z0-9äöüß-]{3,}/g) ?? [];
  return [...new Set(found.filter((token) => !STOPWORDS.has(token) && !/^\d+$/.test(token)))];
}

function hits(text: string, phrase: string): boolean {
  const escaped = phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9äöüß])${escaped}(?:$|[^a-z0-9äöüß])`, 'i').test(text);
}

/** Best keyword category. A tie, or no keyword hit, is unclear. CPV hints only add a point when a keyword already matched. */
export function matchProfileCategory(text: string, cpvCodes: string[], categories: ProfileCategory[]): { label: string; terms: string[] } {
  const haystack = text.toLowerCase();
  const codes = cpvCodes.map((code) => code.replace(/\D/g, ''));
  const scored = categories
    .filter((category) => category.label !== 'unclear' && category.keywords.length)
    .map((category) => {
      const terms = category.keywords.filter((keyword) => hits(haystack, keyword));
      const hint = (category.cpvHints ?? []).find((prefix) => codes.some((code) => code.startsWith(prefix.replace(/\D/g, ''))));
      const score = terms.length + (terms.length && hint ? 1 : 0);
      return { label: category.label, terms: hint && terms.length ? [...terms, hint] : terms, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || (scored.length > 1 && scored[0].score === scored[1].score)) {
    return { label: 'unclear', terms: [] };
  }
  return { label: scored[0].label, terms: [...new Set(scored[0].terms)] };
}

export function blankProfile(name: string): MarketProfile {
  return {
    ...SAP_PROFILE,
    id: `profile-${Date.now()}`,
    name,
    cpvCodes: [],
    includeTerms: [],
    excludeTerms: [],
    countries: [],
    contractNature: 'all',
    categories: [{ label: 'unclear', keywords: [] }],
    overrides: {},
    ignoredSuggestions: [],
    digestChoices: {},
    lastRunId: null,
    lastRunAt: null,
    lastDigestAt: null
  };
}

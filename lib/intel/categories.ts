export const CATEGORY_IDS = [
  'implementation_migration',
  'application_support',
  'licence_maintenance',
  'cloud_hosting',
  'hr_suite',
  'procurement_suite',
  'integration_btp',
  'training_consulting',
  'not_sap',
  'unclear'
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

export const RENEWAL_TARGET_CATEGORIES = ['application_support', 'licence_maintenance', 'cloud_hosting'] as const;

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  implementation_migration: 'Implementation / migration',
  application_support: 'Application support',
  licence_maintenance: 'Licence / maintenance',
  cloud_hosting: 'Cloud / hosting',
  hr_suite: 'HR suite',
  procurement_suite: 'Procurement suite',
  integration_btp: 'Integration / BTP',
  training_consulting: 'Training',
  not_sap: 'Not SAP',
  unclear: 'Unclear'
};

type Rule = {
  id: Exclude<CategoryId, 'unclear'>;
  phrases: string[];
  /** Specific CPV prefixes used only when no keyword matches. */
  cpvAssign: string[];
  /** Extra point when this category already has a keyword hit. */
  cpvBoost: string[];
};

const RULES: Rule[] = [
  {
    id: 'implementation_migration',
    phrases: [
      'implementierung',
      'implementation',
      's/4-conversion',
      's/4 conversion',
      's/4h-conversion',
      's/4hana conversion',
      'systemumstellung',
      'greenfield',
      'brownfield',
      'rollout',
      'einführung',
      'einfuehrung',
      'migration'
    ],
    cpvAssign: [],
    cpvBoost: ['72230']
  },
  {
    id: 'application_support',
    phrases: [
      'anwendungssupport',
      'applikationssupport',
      'application support',
      'application management',
      'anwendungsbetreuung',
      'applikationsbetreuung',
      'sap betrieb',
      'sap-betrieb',
      'systembetrieb',
      'anwendungsbetrieb',
      'basisadministration',
      'system operation',
      'anwendungssupport',
      'supportvertrag',
      'unterstützung',
      'unterstuetzung'
    ],
    cpvAssign: ['72253'],
    cpvBoost: ['72250']
  },
  {
    id: 'licence_maintenance',
    phrases: [
      'lizenz',
      'lizenzen',
      'licence',
      'license',
      'licences',
      'licenses',
      'softwarepflege',
      'wartungsvertrag',
      'pflegevertrag',
      'software maintenance',
      'mietlizenz',
      'nutzungsrecht'
    ],
    cpvAssign: [],
    cpvBoost: ['72267', '72268']
  },
  {
    id: 'cloud_hosting',
    phrases: [
      'hosting',
      'rechenzentrum',
      'private cloud',
      'private-cloud',
      'public cloud',
      'public-cloud',
      'rise with sap',
      'hyperscaler',
      'iaas',
      'cloud'
    ],
    cpvAssign: ['72415', '72416', '72421'],
    cpvBoost: []
  },
  {
    id: 'hr_suite',
    phrases: [
      'successfactors',
      'success factors',
      'employee central',
      'sap hcm',
      'hcm',
      'personalwirtschaft',
      'gehaltsabrechnung',
      'lohnabrechnung',
      'entgeltabrechnung',
      'talentmanagement',
      'human capital'
    ],
    cpvAssign: [],
    cpvBoost: []
  },
  {
    id: 'procurement_suite',
    phrases: ['ariba', 'fieldglass', 'sap ariba', 'e-procurement', 'eprocurement', 'beschaffungsplattform'],
    cpvAssign: [],
    cpvBoost: []
  },
  {
    id: 'integration_btp',
    phrases: [
      'business technology platform',
      'sap btp',
      'btp',
      'schnittstelle',
      'schnittstellen',
      'sap integration',
      'cloud integration',
      'process orchestration',
      'integration'
    ],
    cpvAssign: [],
    cpvBoost: []
  },
  {
    id: 'training_consulting',
    phrases: ['schulung', 'schulungen', 'anwenderschulung', 'training', 'workshop', 'fortbildung', 'coaching'],
    cpvAssign: ['80510', '80530', '80533'],
    cpvBoost: ['80500']
  },
  {
    id: 'not_sap',
    phrases: [
      'schieber',
      'rohrleitung',
      'bauleistung',
      'hochbau',
      'tiefbau',
      'gebäudereinigung',
      'gebaeudereinigung',
      'catering',
      'arzneimittel',
      'möbel',
      'moebel',
      'fahrzeug',
      'straßenbau',
      'strassenbau',
      'abfallentsorgung',
      'gartenbau'
    ],
    cpvAssign: ['15', '16', '18', '33', '34', '42', '44', '45'],
    cpvBoost: []
  }
];

function boundaryPattern(phrase: string): RegExp {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9äöüß])${escaped}(?:$|[^a-z0-9äöüß])`, 'i');
}

const COMPILED = RULES.map((rule) => ({
  ...rule,
  patterns: rule.phrases.map((phrase) => ({ phrase, pattern: boundaryPattern(phrase) }))
}));

export function isCategoryId(value: string): value is CategoryId {
  return (CATEGORY_IDS as readonly string[]).includes(value);
}

export function classifyLot(input: { title: string; description: string; cpvCodes: string[] }): {
  category: CategoryId;
  terms: string[];
  method: 'rule';
} {
  const text = `${input.title}\n${input.description}`.toLowerCase();
  const codes = input.cpvCodes.map((code) => code.replace(/\D/g, ''));
  const scored = COMPILED.map((rule) => {
    const terms = rule.patterns.filter((item) => item.pattern.test(text)).map((item) => item.phrase);
    const assign = rule.cpvAssign.find((prefix) => codes.some((code) => code.startsWith(prefix)));
    const boost = rule.cpvBoost.find((prefix) => codes.some((code) => code.startsWith(prefix)));
    return { id: rule.id, terms, assign, boost };
  });
  const withPhrases = scored.filter((item) => item.terms.length > 0);
  if (!withPhrases.length) {
    const assigned = scored.filter((item) => item.assign);
    if (assigned.length === 1) {
      return { category: assigned[0].id, terms: [assigned[0].assign!], method: 'rule' };
    }
    return { category: 'unclear', terms: [], method: 'rule' };
  }
  const ranked = withPhrases
    .map((item) => ({
      ...item,
      score: item.terms.length + (item.boost ? 1 : 0),
      terms: item.boost ? [...item.terms, item.boost] : item.terms
    }))
    .sort((a, b) => b.score - a.score);
  if (ranked.length > 1 && ranked[0].score === ranked[1].score) {
    return { category: 'unclear', terms: [], method: 'rule' };
  }
  return { category: ranked[0].id, terms: [...new Set(ranked[0].terms)], method: 'rule' };
}

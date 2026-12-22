/**
 * Fields accepted by POST /v3/notices/search.
 * The probe's `result-value-lot-cur` is rejected (unsupportedValue).
 * TED's supported-name list includes `result-value-cur-lot`, and a sample
 * call with that name returned 200. It is the lot-value currency.
 */
export const AWARD_FIELDS = [
  'publication-number',
  'notice-type',
  'publication-date',
  'buyer-name',
  'buyer-country',
  'classification-cpv',
  'main-classification-lot',
  'main-classification-proc',
  'additional-classification-lot',
  'additional-classification-proc',
  'title-lot',
  'title-proc',
  'description-lot',
  'description-proc',
  'winner-name',
  'winner-identifier',
  'winner-country',
  'winner-selection-status',
  'winner-decision-date',
  'tender-value',
  'tender-value-cur',
  'result-value-lot',
  'result-value-cur-lot',
  'result-value-notice',
  'received-submissions-type-val',
  'received-submissions-type-code',
  'result-lot-identifier',
  'tender-lot-identifier',
  'identifier-lot',
  'links',
  'procedure-identifier',
  'duration-period-value-lot',
  'duration-period-unit-lot',
  'contract-duration-start-date-lot',
  'contract-duration-end-date-lot',
  'tender-value-lowest',
  'tender-value-highest',
  'tender-value-cur-lowest',
  'tender-value-cur-highest',
  'estimated-value-lot',
  'estimated-value-proc',
  'estimated-value-cur-lot',
  'estimated-value-cur-proc',
  'award-criterion-type-lot',
  'award-criterion-number-lot',
  'award-criterion-number-weight-lot',
  'framework-agreement-lot'
] as const;

export const TED_SEARCH_URL = 'https://api.ted.europa.eu/v3/notices/search';
export const PAGE_LIMIT = 100;
export const MAX_NOTICES = 5000;

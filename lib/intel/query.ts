export type IntelParams = {
  keywords: string[];
  cpvPrefix: string;
  countries: string[];
  dateFrom: string;
  dateTo: string;
};

function toTedDate(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error(`Invalid date: ${value}`);
  }
  return trimmed.replaceAll('-', '');
}

export function buildAwardQuery(params: IntelParams): string {
  const clauses = ['notice-type IN (can-standard can-social can-desg can-tran)'];

  const terms = params.keywords
    .map((part) => part.trim().replace(/"/g, ''))
    .filter((part) => part.length > 0);
  if (terms.length === 1) {
    clauses.push(`FT = ("${terms[0]}")`);
  } else if (terms.length > 1) {
    clauses.push(`FT = (${terms.map((part) => `"${part}"`).join(' OR ')})`);
  }

  const cpv = params.cpvPrefix.trim();
  if (cpv) {
    const prefix = cpv.endsWith('*') ? cpv : `${cpv}*`;
    if (!/^\d+\*$/.test(prefix)) {
      throw new Error(`Invalid CPV prefix: ${params.cpvPrefix}`);
    }
    clauses.push(`classification-cpv = ${prefix}`);
  }

  const countries = params.countries.map((code) => code.trim().toUpperCase()).filter((code) => code.length > 0);
  if (countries.some((code) => !/^[A-Z]{3}$/.test(code))) {
    throw new Error(`Invalid country code: ${countries.join(', ')}`);
  }
  if (countries.length === 1) {
    clauses.push(`buyer-country = ${countries[0]}`);
  } else if (countries.length > 1) {
    clauses.push(`buyer-country IN (${countries.join(' ')})`);
  }

  const from = toTedDate(params.dateFrom);
  const to = toTedDate(params.dateTo);
  if (from) clauses.push(`publication-date >= ${from}`);
  if (to) clauses.push(`publication-date <= ${to}`);

  return clauses.join(' AND ');
}

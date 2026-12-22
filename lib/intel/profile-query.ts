import type { MarketProfile } from '@/lib/intel/profile-types';
import { isProfileCpv } from '@/lib/intel/profile-types';

function yyyymmdd(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}${month}${day}`;
}

function quote(term: string): string {
  return `"${term.replace(/"/g, '')}"`;
}

export function profileWindow(profile: MarketProfile, today = new Date()): { from: string; to: string } {
  const start = new Date(today);
  start.setFullYear(start.getFullYear() - (profile.dateFromYears || 3));
  return { from: yyyymmdd(start), to: yyyymmdd(today) };
}

export function buildProfileQuery(profile: MarketProfile, noticeTypes: string[]): string {
  if (!profile.cpvCodes.length && !profile.includeTerms.length) {
    throw new Error('Add a CPV code or a search term before loading this market.');
  }
  if (profile.cpvCodes.some((code) => !isProfileCpv(code))) {
    throw new Error(`Invalid CPV code: ${profile.cpvCodes.join(', ')}`);
  }
  const clauses = [`notice-type IN (${noticeTypes.join(' ')})`];
  if (profile.includeTerms.length === 1) clauses.push(`FT = (${quote(profile.includeTerms[0])})`);
  else if (profile.includeTerms.length > 1) {
    clauses.push(`FT = (${profile.includeTerms.map((term) => quote(term)).join(' OR ')})`);
  }
  if (profile.cpvCodes.length === 1) clauses.push(`classification-cpv = ${profile.cpvCodes[0]}`);
  else if (profile.cpvCodes.length > 1) {
    clauses.push(`(${profile.cpvCodes.map((code) => `classification-cpv = ${code}`).join(' OR ')})`);
  }
  for (const term of profile.excludeTerms) clauses.push(`NOT FT = (${quote(term)})`);
  if (profile.countries.length === 1) clauses.push(`buyer-country = ${profile.countries[0]}`);
  else if (profile.countries.length > 1) clauses.push(`buyer-country IN (${profile.countries.join(' ')})`);
  const window = profileWindow(profile);
  clauses.push(`publication-date >= ${window.from}`);
  clauses.push(`publication-date <= ${window.to}`);
  if (profile.contractNature !== 'all') clauses.push(`contract-nature = ${profile.contractNature}`);
  return clauses.join(' AND ');
}

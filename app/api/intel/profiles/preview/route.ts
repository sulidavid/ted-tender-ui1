import { NextRequest, NextResponse } from 'next/server';
import { buildProfileQuery } from '@/lib/intel/profile-query';
import { blankProfile, type MarketProfile } from '@/lib/intel/profile-types';
import { TedSearchError } from '@/lib/intel/ted-awards';
import { searchNotices } from '@/lib/intel/ted-search';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function titleOf(notice: Record<string, unknown>): string | null {
  const value = notice['title-proc'] ?? notice['title-lot'];
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const inner = record.deu ?? record.eng ?? Object.values(record)[0];
    if (typeof inner === 'string') return inner;
    if (Array.isArray(inner) && typeof inner[0] === 'string') return inner[0];
  }
  return null;
}

async function count(query: string): Promise<{ count: number | null; error?: string }> {
  try {
    const result = await searchNotices(query, ['publication-number'], 1);
    return { count: result.total };
  } catch (error) {
    if (error instanceof TedSearchError) return { count: null, error: error.body };
    return { count: null, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

export async function POST(request: NextRequest) {
  try {
    const draft = { ...blankProfile('draft'), ...(await request.json()) } as MarketProfile;
    const awardTypes = ['can-standard', 'can-social', 'can-desg', 'can-tran'];
    const items: { kind: string; value: string; count: number | null; removed: number | null; error?: string }[] = [];
    for (const code of draft.cpvCodes) {
      const alone = { ...draft, cpvCodes: [code], includeTerms: [], excludeTerms: [] };
      const result = await count(buildProfileQuery(alone, awardTypes));
      items.push({ kind: 'cpv', value: code, count: result.count, removed: null, error: result.error });
    }
    for (const term of draft.includeTerms) {
      const alone = { ...draft, includeTerms: [term], excludeTerms: [] };
      const result = await count(buildProfileQuery(alone, awardTypes));
      items.push({ kind: 'include', value: term, count: result.count, removed: null, error: result.error });
    }
    const base = await count(buildProfileQuery({ ...draft, excludeTerms: [] }, awardTypes));
    for (const term of draft.excludeTerms) {
      const withTerm = await count(buildProfileQuery({ ...draft, excludeTerms: [term] }, awardTypes));
      const removed = base.count != null && withTerm.count != null ? base.count - withTerm.count : null;
      items.push({ kind: 'exclude', value: term, count: withTerm.count, removed, error: withTerm.error ?? base.error });
    }
    let sample: { total: number | null; titles: string[]; error?: string } = { total: null, titles: [] };
    try {
      const result = await searchNotices(buildProfileQuery(draft, awardTypes), ['publication-number', 'title-proc', 'title-lot'], 10);
      sample = {
        total: result.total,
        titles: result.notices.map((notice) => titleOf(notice)).filter((title): title is string => !!title)
      };
    } catch (error) {
      sample = { total: null, titles: [], error: error instanceof TedSearchError ? error.body : error instanceof Error ? error.message : 'Unknown error' };
    }
    return NextResponse.json({ items, sample });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

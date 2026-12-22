import { NextRequest, NextResponse } from 'next/server';
import { getProfile } from '@/lib/intel/profile';
import { buildProfileQuery, profileWindow } from '@/lib/intel/profile-query';
import { TedSearchError } from '@/lib/intel/ted-awards';
import { searchNotices } from '@/lib/intel/ted-search';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function text(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return text(record.deu ?? record.eng ?? Object.values(record)[0]);
  }
  return null;
}

function link(notice: Record<string, unknown>): string | null {
  const links = notice.links as { html?: Record<string, string> } | undefined;
  const html = links?.html;
  if (!html) return null;
  return html.ENG || html.DEU || Object.values(html)[0] || null;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { profileId?: string };
    const profile = body.profileId ? getProfile(body.profileId) : null;
    if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    const today = profileWindow(profile).to;
    const query = `${buildProfileQuery(profile, ['cn-standard', 'cn-social'])} AND deadline >= ${today}`;
    const result = await searchNotices(
      query,
      ['publication-number', 'buyer-name', 'title-proc', 'title-lot', 'publication-date', 'deadline-receipt-tender-date-lot', 'links'],
      100
    );
    return NextResponse.json({
      total: result.total,
      tenders: result.notices.map((notice) => ({
        publicationNumber: text(notice['publication-number']),
        title: text(notice['title-proc']) ?? text(notice['title-lot']),
        buyerName: text(notice['buyer-name']),
        deadline: text(notice['deadline-receipt-tender-date-lot'])?.slice(0, 10) ?? null,
        publicationDate: text(notice['publication-date'])?.slice(0, 10) ?? null,
        tedUrl: link(notice)
      }))
    });
  } catch (error) {
    if (error instanceof TedSearchError) return NextResponse.json({ error: error.body }, { status: error.status || 502 });
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

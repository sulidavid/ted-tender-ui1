import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { linkContractNotices } from '@/lib/intel/link';
import { getProfile, markProfileRun } from '@/lib/intel/profile';
import { buildProfileQuery } from '@/lib/intel/profile-query';
import { buildAwardQuery } from '@/lib/intel/query';
import { saveRun } from '@/lib/intel/store';
import { TedSearchError, fetchAwardNotices } from '@/lib/intel/ted-awards';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const BodySchema = z.object({
  profileId: z.string().optional(),
  keywords: z.array(z.string()).default([]),
  cpvPrefix: z.string().default(''),
  countries: z.array(z.string()).default([]),
  dateFrom: z.string().default(''),
  dateTo: z.string().default('')
});

export async function POST(request: NextRequest) {
  try {
    const json = await request.json();
    const params = BodySchema.parse(json);
    const profile = params.profileId ? getProfile(params.profileId) : null;
    if (params.profileId && !profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    const query = profile
      ? buildProfileQuery(profile, ['can-standard', 'can-social', 'can-desg', 'can-tran'])
      : buildAwardQuery(params);
    const { notices, total } = await fetchAwardNotices(query);
    const stored = profile
      ? {
          keywords: profile.includeTerms,
          cpvPrefix: profile.cpvCodes[0] ?? '',
          countries: profile.countries,
          dateFrom: '',
          dateTo: ''
        }
      : params;
    const id = saveRun(stored, total, notices);
    await linkContractNotices(id);
    if (profile) markProfileRun(profile.id, id);
    return NextResponse.json({ id, total, ingested: notices.length, query });
  } catch (error) {
    if (error instanceof TedSearchError) {
      return NextResponse.json({ error: error.body }, { status: error.status || 502 });
    }
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

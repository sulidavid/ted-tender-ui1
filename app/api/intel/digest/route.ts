import { NextRequest, NextResponse } from 'next/server';
import { buildDigest } from '@/lib/intel/digest';
import { rowsForRun } from '@/lib/intel/stats';
import { getProfile, saveProfile } from '@/lib/intel/profile';
import { todayIso, type MarketLot } from '@/lib/intel/market-view';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function asLots(rows: Record<string, unknown>[]): MarketLot[] {
  return rows.map((row) => ({
    publicationNumber: String(row.publication_number),
    lotId: (row.lot_id as string | null) ?? null,
    buyerName: (row.buyer_name as string | null) ?? null,
    winnerName: (row.winner_name as string | null) ?? null,
    publicationDate: (row.publication_date as string | null) ?? null,
    awardDate: (row.award_date as string | null) ?? null,
    contractEnd: (row.contract_end as string | null) ?? null,
    durationMonths: (row.duration_months as number | null) ?? null,
    valueEur: (row.value_eur as number | null) ?? null,
    valueRaw: (row.value_raw as string | null) ?? null,
    valueValid: row.value_valid === 1,
    isFramework: (row.is_framework as number | null) ?? null,
    alignmentOk: row.alignment_ok === 1,
    nTenders: (row.n_tenders as number | null) ?? null,
    cpv: (row.cpv as string | null) ?? null,
    titleLot: (row.title_lot as string | null) ?? null,
    titleProc: (row.title_proc as string | null) ?? null,
    descriptionLot: (row.description_lot as string | null) ?? null,
    descriptionProc: (row.description_proc as string | null) ?? null,
    tedUrl: (row.ted_url as string | null) ?? null
  }));
}

export async function GET(request: NextRequest) {
  const profile = getProfile(request.nextUrl.searchParams.get('profile') ?? '');
  if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
  if (!profile.lastRunId) return NextResponse.json({ error: 'This profile has not been loaded from TED yet.' }, { status: 400 });
  const rows = rowsForRun(profile.lastRunId);
  if (!rows) return NextResponse.json({ error: 'Run not found' }, { status: 404 });
  const openResponse = await fetch(new URL('/api/intel/open', request.url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileId: profile.id })
  });
  const openJson = (await openResponse.json()) as { tenders?: { publicationNumber: string | null; title: string | null; buyerName: string | null; deadline: string | null; publicationDate: string | null; tedUrl: string | null }[]; error?: string };
  if (!openResponse.ok) return NextResponse.json({ error: openJson.error ?? 'Open tender search failed' }, { status: openResponse.status });
  const digest = buildDigest(
    profile,
    asLots(rows as Record<string, unknown>[]),
    (openJson.tenders ?? []).map((tender) => ({
      publicationNumber: tender.publicationNumber ?? '',
      title: tender.title,
      buyerName: tender.buyerName,
      deadline: tender.deadline,
      publicationDate: tender.publicationDate,
      tedUrl: tender.tedUrl
    })),
    todayIso()
  );
  return NextResponse.json({ digest, choices: profile.digestChoices });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { profileId?: string; key?: string; choice?: 'bid' | 'watch' | 'skip' };
  const profile = body.profileId ? getProfile(body.profileId) : null;
  if (!profile || !body.key || !body.choice) return NextResponse.json({ error: 'Missing profile, lot, or choice.' }, { status: 400 });
  if (!['bid', 'watch', 'skip'].includes(body.choice)) return NextResponse.json({ error: 'Choice must be bid, watch, or skip.' }, { status: 400 });
  const saved = saveProfile({ ...profile, digestChoices: { ...profile.digestChoices, [body.key]: body.choice } });
  return NextResponse.json({ choices: saved.digestChoices });
}

import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/intel/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function xmlUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const notice = JSON.parse(raw) as { links?: { xml?: Record<string, string> } };
    const xml = notice.links?.xml;
    if (!xml) return null;
    return xml.ENG || xml.DEU || Object.values(xml)[0] || null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const run = Number(request.nextUrl.searchParams.get('run'));
  const publication = request.nextUrl.searchParams.get('publication') ?? '';
  const lot = request.nextUrl.searchParams.get('lot') ?? '';
  if (!Number.isInteger(run) || run < 1 || !publication) return NextResponse.json({ error: 'Missing run or publication.' }, { status: 400 });
  const row = getDb()
    .prepare(
      `SELECT lots.*, notices.raw_json FROM lots
       LEFT JOIN notices ON notices.publication_number = lots.publication_number
       WHERE lots.run_id = ? AND lots.publication_number = ? AND (lots.lot_id = ? OR ? = '')
       LIMIT 1`
    )
    .get(run, publication, lot, lot) as Record<string, unknown> | undefined;
  if (!row) return NextResponse.json({ error: 'Lot not found' }, { status: 404 });
  return NextResponse.json({
    publicationNumber: row.publication_number,
    lotId: row.lot_id,
    buyerName: row.buyer_name,
    winnerName: row.alignment_ok === 1 ? row.winner_name : null,
    titleLot: row.title_lot,
    titleProc: row.title_proc,
    descriptionLot: row.description_lot,
    descriptionProc: row.description_proc,
    cpv: row.cpv,
    category: row.category,
    nTenders: row.n_tenders,
    valueRaw: row.alignment_ok === 1 ? row.value_raw : null,
    valueValid: row.value_valid === 1,
    valueEur: row.alignment_ok === 1 ? row.value_eur : null,
    isFramework: row.is_framework,
    alignmentOk: row.alignment_ok === 1,
    contractEnd: row.contract_end,
    awardDate: row.award_date,
    durationMonths: row.duration_months,
    tedUrl: row.ted_url,
    xmlUrl: xmlUrl(typeof row.raw_json === 'string' ? row.raw_json : null)
  });
}

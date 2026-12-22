import { NextRequest, NextResponse } from 'next/server';
import { rowsForRun } from '@/lib/intel/stats';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const run = Number(request.nextUrl.searchParams.get('run'));
  if (!Number.isInteger(run) || run < 1) {
    return NextResponse.json({ error: 'Missing run id' }, { status: 400 });
  }
  const rows = rowsForRun(run);
  if (!rows) return NextResponse.json({ error: 'Run not found' }, { status: 404 });
  return NextResponse.json({
    rows: rows.map((row) => {
      const record = row as Record<string, unknown>;
      return {
        publicationNumber: record.publication_number,
        lotId: record.lot_id,
        buyerName: record.buyer_name,
        buyerCountry: record.buyer_country,
        publicationDate: record.publication_date,
        winnerName: record.winner_name,
        winnerId: record.winner_id,
        valueRaw: record.value_raw,
        valueClean: record.value_clean,
        valueValid: record.value_valid === 1,
        valueEur: record.value_eur,
        currency: record.currency,
        nTenders: record.n_tenders,
        cpv: record.cpv,
        alignmentOk: record.alignment_ok === 1,
        tedUrl: record.ted_url,
        durationMonths: record.duration_months,
        durationRaw: record.duration_raw,
        contractStart: record.contract_start,
        contractEnd: record.contract_end,
        awardDate: record.award_date,
        isFramework: record.is_framework,
        priceWeightPct: record.price_weight_pct,
        qualityWeightPct: record.quality_weight_pct,
        procedureId: record.procedure_id,
        awardNoticeType: record.award_notice_type,
        matchStatus: record.match_status,
        matchNotice: record.match_notice,
        matchEstimateRaw: record.match_estimate_raw,
        matchEstimateEur: record.match_estimate_eur,
        tenderLowRaw: record.tender_low_raw,
        tenderHighRaw: record.tender_high_raw,
        estimatedRaw: record.estimated_raw,
        titleLot: record.title_lot,
        titleProc: record.title_proc,
        descriptionLot: record.description_lot,
        descriptionProc: record.description_proc,
        category: record.category,
        categoryMethod: record.category_method,
        categoryTerms: record.category_terms,
        categoryReason: record.category_reason
      };
    })
  });
}

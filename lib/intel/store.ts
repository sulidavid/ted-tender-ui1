import { getDb } from '@/lib/intel/db';
import { normalizeNotice, type NoticeJson } from '@/lib/intel/normalize';
import type { IntelParams } from '@/lib/intel/query';

export function saveRun(params: IntelParams, total: number | null, notices: NoticeJson[]): number {
  const db = getDb();
  const insertNotice = db.prepare(
    `INSERT INTO notices (publication_number, raw_json, fetched_at)
     VALUES (@publication_number, @raw_json, @fetched_at)
     ON CONFLICT(publication_number) DO UPDATE SET
       raw_json = excluded.raw_json,
       fetched_at = excluded.fetched_at`
  );
  const insertLot = db.prepare(
    `INSERT INTO lots (
      run_id, publication_number, lot_id, buyer_name, buyer_country, publication_date,
      winner_name, winner_id, value_raw, value_clean, value_valid, value_eur, currency,
      n_tenders, cpv, alignment_ok, ted_url,
      duration_months, duration_raw, contract_start, contract_end, award_date,
      tender_value_raw, tender_value_clean, tender_value_valid, tender_value_eur, tender_value_currency,
      tender_low_raw, tender_low_clean, tender_low_valid, tender_low_eur, tender_low_currency,
      tender_high_raw, tender_high_clean, tender_high_valid, tender_high_eur, tender_high_currency,
      estimated_raw, estimated_clean, estimated_valid, estimated_eur, estimated_currency,
      is_framework, price_weight_pct, quality_weight_pct, procedure_id, award_notice_type,
      title_lot, title_proc, description_lot, description_proc,
      category, category_method, category_terms
    ) VALUES (
      @run_id, @publication_number, @lot_id, @buyer_name, @buyer_country, @publication_date,
      @winner_name, @winner_id, @value_raw, @value_clean, @value_valid, @value_eur, @currency,
      @n_tenders, @cpv, @alignment_ok, @ted_url,
      @duration_months, @duration_raw, @contract_start, @contract_end, @award_date,
      @tender_value_raw, @tender_value_clean, @tender_value_valid, @tender_value_eur, @tender_value_currency,
      @tender_low_raw, @tender_low_clean, @tender_low_valid, @tender_low_eur, @tender_low_currency,
      @tender_high_raw, @tender_high_clean, @tender_high_valid, @tender_high_eur, @tender_high_currency,
      @estimated_raw, @estimated_clean, @estimated_valid, @estimated_eur, @estimated_currency,
      @is_framework, @price_weight_pct, @quality_weight_pct, @procedure_id, @award_notice_type,
      @title_lot, @title_proc, @description_lot, @description_proc,
      @category, @category_method, @category_terms
    )`
  );

  const run = db.transaction(() => {
    const created = db
      .prepare(`INSERT INTO runs (params_json, created_at, total, ingested) VALUES (?, ?, ?, ?)`)
      .run(JSON.stringify(params), new Date().toISOString(), total, notices.length);
    const runId = Number(created.lastInsertRowid);
    const fetchedAt = new Date().toISOString();

    for (const notice of notices) {
      const publicationNumber = notice['publication-number'];
      if (typeof publicationNumber !== 'string' || !publicationNumber.trim()) {
        throw new Error('TED notice is missing publication-number');
      }
      insertNotice.run({
        publication_number: publicationNumber,
        raw_json: JSON.stringify(notice),
        fetched_at: fetchedAt
      });
      for (const lot of normalizeNotice(notice)) {
        insertLot.run({
          run_id: runId,
          publication_number: lot.publicationNumber,
          lot_id: lot.lotId,
          buyer_name: lot.buyerName,
          buyer_country: lot.buyerCountry,
          publication_date: lot.publicationDate,
          winner_name: lot.winnerName,
          winner_id: lot.winnerId,
          value_raw: lot.valueRaw,
          value_clean: lot.valueClean,
          value_valid: lot.valueValid,
          value_eur: lot.valueEur,
          currency: lot.currency,
          n_tenders: lot.nTenders,
          cpv: lot.cpv,
          alignment_ok: lot.alignmentOk,
          ted_url: lot.tedUrl,
          duration_months: lot.durationMonths,
          duration_raw: lot.durationRaw,
          contract_start: lot.contractStart,
          contract_end: lot.contractEnd,
          award_date: lot.awardDate,
          tender_value_raw: lot.tenderValueRaw,
          tender_value_clean: lot.tenderValueClean,
          tender_value_valid: lot.tenderValueValid,
          tender_value_eur: lot.tenderValueEur,
          tender_value_currency: lot.tenderValueCurrency,
          tender_low_raw: lot.tenderLowRaw,
          tender_low_clean: lot.tenderLowClean,
          tender_low_valid: lot.tenderLowValid,
          tender_low_eur: lot.tenderLowEur,
          tender_low_currency: lot.tenderLowCurrency,
          tender_high_raw: lot.tenderHighRaw,
          tender_high_clean: lot.tenderHighClean,
          tender_high_valid: lot.tenderHighValid,
          tender_high_eur: lot.tenderHighEur,
          tender_high_currency: lot.tenderHighCurrency,
          estimated_raw: lot.estimatedRaw,
          estimated_clean: lot.estimatedClean,
          estimated_valid: lot.estimatedValid,
          estimated_eur: lot.estimatedEur,
          estimated_currency: lot.estimatedCurrency,
          is_framework: lot.isFramework,
          price_weight_pct: lot.priceWeightPct,
          quality_weight_pct: lot.qualityWeightPct,
          procedure_id: lot.procedureId,
          award_notice_type: lot.awardNoticeType,
          title_lot: lot.titleLot,
          title_proc: lot.titleProc,
          description_lot: lot.descriptionLot,
          description_proc: lot.descriptionProc,
          category: lot.category,
          category_method: lot.categoryMethod,
          category_terms: lot.categoryTerms
        });
      }
    }
    return runId;
  });

  return run();
}

import { getDb } from '../lib/intel/db';
import { loadMonth } from '../lib/intel/year-load';

const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
const only = process.argv[2];

async function main() {
  const db = getDb();
  for (const month of months) {
    if (only && month !== only) continue;
    const row = db.prepare(`SELECT status FROM year_months WHERE month = ?`).get(month) as { status: string } | undefined;
    if (row?.status === 'done' && process.argv[3] !== '--reload') {
      console.log('skip', month);
      continue;
    }
    console.log('loading', month);
    const result = await loadMonth(month);
    console.log('done', month, result.ingested, 'of', result.total);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message.slice(0, 500) : error);
  process.exit(1);
});

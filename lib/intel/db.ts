import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const DB_PATH = path.join(process.cwd(), 'data', 'intel.db');

let database: Database.Database | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS notices (
  publication_number TEXT PRIMARY KEY,
  raw_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY,
  params_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  total INTEGER,
  ingested INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lots (
  id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL,
  publication_number TEXT NOT NULL,
  lot_id TEXT,
  buyer_name TEXT,
  buyer_country TEXT,
  publication_date TEXT,
  winner_name TEXT,
  winner_id TEXT,
  value_raw TEXT,
  value_clean REAL,
  value_valid INTEGER NOT NULL,
  value_eur REAL,
  currency TEXT,
  n_tenders INTEGER,
  cpv TEXT,
  alignment_ok INTEGER NOT NULL,
  ted_url TEXT,
  duration_months REAL,
  duration_raw TEXT,
  contract_start TEXT,
  contract_end TEXT,
  award_date TEXT,
  tender_value_raw TEXT,
  tender_value_clean REAL,
  tender_value_valid INTEGER,
  tender_value_eur REAL,
  tender_value_currency TEXT,
  tender_low_raw TEXT,
  tender_low_clean REAL,
  tender_low_valid INTEGER,
  tender_low_eur REAL,
  tender_low_currency TEXT,
  tender_high_raw TEXT,
  tender_high_clean REAL,
  tender_high_valid INTEGER,
  tender_high_eur REAL,
  tender_high_currency TEXT,
  estimated_raw TEXT,
  estimated_clean REAL,
  estimated_valid INTEGER,
  estimated_eur REAL,
  estimated_currency TEXT,
  is_framework INTEGER,
  price_weight_pct REAL,
  quality_weight_pct REAL,
  procedure_id TEXT,
  award_notice_type TEXT,
  match_status TEXT,
  match_notice TEXT,
  match_estimate_raw TEXT,
  match_estimate_clean REAL,
  match_estimate_valid INTEGER,
  match_estimate_eur REAL,
  match_estimate_currency TEXT,
  title_lot TEXT,
  title_proc TEXT,
  description_lot TEXT,
  description_proc TEXT,
  category TEXT,
  category_method TEXT,
  category_terms TEXT,
  category_confidence TEXT,
  category_reason TEXT,
  FOREIGN KEY (run_id) REFERENCES runs(id)
);
CREATE INDEX IF NOT EXISTS lots_run ON lots(run_id);
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const ADDED_LOT_COLUMNS: [string, string][] = [
  ['duration_months', 'REAL'],
  ['duration_raw', 'TEXT'],
  ['contract_start', 'TEXT'],
  ['contract_end', 'TEXT'],
  ['award_date', 'TEXT'],
  ['tender_value_raw', 'TEXT'],
  ['tender_value_clean', 'REAL'],
  ['tender_value_valid', 'INTEGER'],
  ['tender_value_eur', 'REAL'],
  ['tender_value_currency', 'TEXT'],
  ['tender_low_raw', 'TEXT'],
  ['tender_low_clean', 'REAL'],
  ['tender_low_valid', 'INTEGER'],
  ['tender_low_eur', 'REAL'],
  ['tender_low_currency', 'TEXT'],
  ['tender_high_raw', 'TEXT'],
  ['tender_high_clean', 'REAL'],
  ['tender_high_valid', 'INTEGER'],
  ['tender_high_eur', 'REAL'],
  ['tender_high_currency', 'TEXT'],
  ['estimated_raw', 'TEXT'],
  ['estimated_clean', 'REAL'],
  ['estimated_valid', 'INTEGER'],
  ['estimated_eur', 'REAL'],
  ['estimated_currency', 'TEXT'],
  ['is_framework', 'INTEGER'],
  ['price_weight_pct', 'REAL'],
  ['quality_weight_pct', 'REAL'],
  ['procedure_id', 'TEXT'],
  ['award_notice_type', 'TEXT'],
  ['match_status', 'TEXT'],
  ['match_notice', 'TEXT'],
  ['match_estimate_raw', 'TEXT'],
  ['match_estimate_clean', 'REAL'],
  ['match_estimate_valid', 'INTEGER'],
  ['match_estimate_eur', 'REAL'],
  ['match_estimate_currency', 'TEXT'],
  ['title_lot', 'TEXT'],
  ['title_proc', 'TEXT'],
  ['description_lot', 'TEXT'],
  ['description_proc', 'TEXT'],
  ['category', 'TEXT'],
  ['category_method', 'TEXT'],
  ['category_terms', 'TEXT'],
  ['category_confidence', 'TEXT'],
  ['category_reason', 'TEXT']
];

function ensureLotColumns(db: Database.Database): void {
  const present = new Set(
    (db.prepare(`PRAGMA table_info(lots)`).all() as { name: string }[]).map((column) => column.name)
  );
  for (const [name, type] of ADDED_LOT_COLUMNS) {
    if (!present.has(name)) db.exec(`ALTER TABLE lots ADD COLUMN ${name} ${type}`);
  }
}

export function getDb(): Database.Database {
  if (!database) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    database = new Database(DB_PATH);
    database.pragma('journal_mode = WAL');
    database.pragma('foreign_keys = ON');
    database.exec(SCHEMA);
    ensureLotColumns(database);
  }
  database.exec(`CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  database.exec(`CREATE TABLE IF NOT EXISTS year_notices (
    publication_number TEXT PRIMARY KEY,
    publication_date TEXT,
    buyer_name TEXT,
    buyer_country TEXT,
    ted_url TEXT,
    winners TEXT NOT NULL,
    shared INTEGER NOT NULL,
    month TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS year_lots (
    publication_number TEXT NOT NULL,
    lot_id TEXT NOT NULL,
    title TEXT,
    cpv TEXT,
    division TEXT,
    value_raw TEXT,
    value_eur REAL,
    currency TEXT,
    value_valid INTEGER NOT NULL,
    award_date TEXT,
    lot_winner TEXT,
    buyer_name TEXT,
    buyer_country TEXT,
    PRIMARY KEY (publication_number, lot_id)
  );
  CREATE TABLE IF NOT EXISTS year_months (
    month TEXT PRIMARY KEY,
    total INTEGER,
    ingested INTEGER NOT NULL,
    status TEXT NOT NULL,
    error TEXT
  );
  CREATE INDEX IF NOT EXISTS year_lots_division ON year_lots(division);
  CREATE INDEX IF NOT EXISTS year_lots_country ON year_lots(buyer_country);
  CREATE INDEX IF NOT EXISTS year_notices_month ON year_notices(month);`);
  return database;
}

import { getDb } from '@/lib/intel/db';
import { SAP_PROFILE, type MarketProfile } from '@/lib/intel/profile-types';

type Row = { id: string; name: string; json: string; created_at: string; updated_at: string };

function parse(row: Row): MarketProfile {
  const stored = JSON.parse(row.json) as MarketProfile;
  return { ...SAP_PROFILE, ...stored, id: row.id, name: stored.name || row.name };
}

export function listProfiles(): MarketProfile[] {
  const db = getDb();
  const count = db.prepare(`SELECT COUNT(*) AS n FROM profiles`).get() as { n: number };
  if (!count.n) {
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO profiles (id, name, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).run(
      SAP_PROFILE.id,
      SAP_PROFILE.name,
      JSON.stringify(SAP_PROFILE),
      now,
      now
    );
  }
  return (db.prepare(`SELECT id, name, json, created_at, updated_at FROM profiles ORDER BY created_at`).all() as Row[]).map(parse);
}

export function getProfile(id: string): MarketProfile | null {
  const db = getDb();
  const row = db.prepare(`SELECT id, name, json, created_at, updated_at FROM profiles WHERE id = ?`).get(id) as Row | undefined;
  return row ? parse(row) : null;
}

export function saveProfile(profile: MarketProfile): MarketProfile {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db.prepare(`SELECT created_at FROM profiles WHERE id = ?`).get(profile.id) as { created_at: string } | undefined;
  db.prepare(
    `INSERT INTO profiles (id, name, json, created_at, updated_at) VALUES (@id, @name, @json, @created_at, @updated_at)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, json = excluded.json, updated_at = excluded.updated_at`
  ).run({
    id: profile.id,
    name: profile.name,
    json: JSON.stringify(profile),
    created_at: existing?.created_at ?? now,
    updated_at: now
  });
  return getProfile(profile.id) ?? profile;
}

export function markProfileRun(id: string, runId: number): void {
  const profile = getProfile(id);
  if (!profile) return;
  saveProfile({ ...profile, lastRunId: runId, lastRunAt: new Date().toISOString() });
}

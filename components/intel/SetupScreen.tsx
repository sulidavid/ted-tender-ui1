'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ACTIVE_PROFILE_KEY, blankProfile, type MarketProfile, type ProfileCategory } from '@/lib/intel/profile-types';
import styles from '@/app/intel/intel.module.css';

type SuggestedCpv = { code: string; on: boolean; suggested: boolean };
type PreviewItem = { kind: string; value: string; count: number | null; removed: number | null; error?: string };

export default function SetupScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const [name, setName] = useState('New market');
  const [sentence, setSentence] = useState('');
  const [csv, setCsv] = useState('');
  const [winner, setWinner] = useState(params.get('winner') ?? '');
  const [winners, setWinners] = useState<string[]>([]);
  const [cpv, setCpv] = useState<SuggestedCpv[]>([]);
  const [includeTerms, setIncludeTerms] = useState('');
  const [excludeTerms, setExcludeTerms] = useState('');
  const [countries, setCountries] = useState('DEU');
  const [years, setYears] = useState(3);
  const [minValue, setMinValue] = useState('');
  const [maxValue, setMaxValue] = useState('');
  const [nature, setNature] = useState<MarketProfile['contractNature']>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [categories, setCategories] = useState<ProfileCategory[]>([{ label: 'unclear', keywords: [] }]);
  const [preview, setPreview] = useState<{ items: PreviewItem[]; sample: { total: number | null; titles: string[]; error?: string } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function applyDraft(body: { cpv?: [string, number][]; terms?: [string, number][]; categories?: ProfileCategory[]; categoryError?: string; errors?: string[]; error?: string }) {
    if (body.error) setError(body.error);
    setCpv((body.cpv ?? []).map(([code]) => ({ code, on: true, suggested: false })));
    setIncludeTerms((body.terms ?? []).slice(0, 8).map(([term]) => term).join(', '));
    if (body.categories?.length) setCategories([...body.categories, { label: 'unclear', keywords: [] }]);
    if (body.categoryError) setError(body.categoryError);
    if (body.errors?.length) setError(body.errors.join('\n'));
  }

  useEffect(() => {
    const publication = params.get('like');
    const run = params.get('run');
    if (!publication || !run) return;
    void fetch('/api/intel/profiles/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publication, lot: params.get('lot') ?? '', run: Number(run) })
    })
      .then((response) => response.json())
      .then(applyDraft);
  }, [params]);

  useEffect(() => {
    void fetch('/api/intel/profiles')
      .then((response) => response.json())
      .then(async (body: { profiles?: MarketProfile[] }) => {
        const activeId = window.localStorage.getItem(ACTIVE_PROFILE_KEY);
        const active = body.profiles?.find((profile) => profile.id === activeId) ?? body.profiles?.[0];
        if (active && !params.get('like')) {
          setEditingId(active.id);
          setName(active.name);
          setCpv(active.cpvCodes.map((code) => ({ code, on: true, suggested: false })));
          setIncludeTerms(active.includeTerms.join(', '));
          setExcludeTerms(active.excludeTerms.join(', '));
          setCountries(active.countries.join(', '));
          setYears(active.dateFromYears);
          setNature(active.contractNature);
          setMinValue(active.minValue == null ? '' : String(active.minValue));
          setMaxValue(active.maxValue == null ? '' : String(active.maxValue));
          setCategories(active.categories);
        }
        if (!active?.lastRunId) return;
        const rows = (await fetch(`/api/intel/rows?run=${active.lastRunId}`).then((response) => response.json())) as {
          rows?: { winnerName: string | null; alignmentOk: boolean }[];
        };
        setWinners([...new Set((rows.rows ?? []).filter((row) => row.alignmentOk && row.winnerName).map((row) => row.winnerName as string))].sort());
      });
  }, []);

  function draftProfile(): MarketProfile {
    const base = blankProfile(name.trim() || 'New market');
    return {
      ...base,
      id: editingId ?? base.id,
      cpvCodes: cpv.filter((item) => item.on).map((item) => item.code),
      includeTerms: includeTerms.split(',').map((term) => term.trim()).filter(Boolean),
      excludeTerms: excludeTerms.split(',').map((term) => term.trim()).filter(Boolean),
      countries: countries.split(',').map((code) => code.trim()).filter(Boolean),
      dateFromYears: years,
      contractNature: nature,
      minValue: minValue.trim() ? Number(minValue) : null,
      maxValue: maxValue.trim() ? Number(maxValue) : null,
      categories
    };
  }

  async function describe() {
    setEditingId(null);
    setBusy(true);
    setError(null);
    const response = await fetch('/api/intel/profiles/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sentence })
    });
    const body = (await response.json()) as {
      error?: string;
      cpvCodes?: { code: string; suggested: boolean }[];
      rejectedCpv?: string[];
      includeTerms?: string[];
      excludeTerms?: string[];
      categories?: ProfileCategory[];
    };
    setBusy(false);
    if (!response.ok) {
      setError(body.error ?? 'Suggestion failed');
      return;
    }
    setCpv((body.cpvCodes ?? []).map((item) => ({ code: item.code, on: false, suggested: true })));
    setIncludeTerms((body.includeTerms ?? []).join(', '));
    setExcludeTerms((body.excludeTerms ?? []).join(', '));
    if (body.categories?.length) setCategories([...body.categories, { label: 'unclear', keywords: [] }]);
    if (body.rejectedCpv?.length) setError(`These CPV codes are not 8 digits and were left out: ${body.rejectedCpv.join(', ')}`);
  }

  async function upload() {
    setEditingId(null);
    setBusy(true);
    setError(null);
    const publicationNumbers = csv.split(/[^0-9-]+/).filter((value) => /^\d+-\d{4}$/.test(value));
    const response = await fetch('/api/intel/profiles/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publicationNumbers })
    });
    const body = await response.json();
    setBusy(false);
    applyDraft(body);
  }

  async function fromWinner() {
    setEditingId(null);
    setBusy(true);
    setError(null);
    const activeId = window.localStorage.getItem(ACTIVE_PROFILE_KEY);
    const profiles = (await fetch('/api/intel/profiles').then((response) => response.json())) as { profiles?: MarketProfile[] };
    const active = profiles.profiles?.find((profile) => profile.id === activeId);
    const response = await fetch('/api/intel/profiles/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ winner, run: active?.lastRunId ?? undefined })
    });
    const body = await response.json();
    setBusy(false);
    applyDraft(body);
    setName(winner);
  }

  async function check() {
    setBusy(true);
    setError(null);
    const response = await fetch('/api/intel/profiles/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draftProfile())
    });
    const body = await response.json();
    setBusy(false);
    if (!response.ok) setError(body.error ?? 'TED search failed');
    else setPreview(body);
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    const response = await fetch('/api/intel/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draftProfile())
    });
    const body = (await response.json()) as { profile?: MarketProfile; error?: string };
    setBusy(false);
    if (!response.ok || !body.profile) {
      setError(body.error ?? 'The profile was not saved.');
      return;
    }
    window.localStorage.setItem(ACTIVE_PROFILE_KEY, body.profile.id);
    router.push('/intel');
  }

  return (
    <main className="page-shell">
      <p><Link href="/intel">Back</Link></p>
      <h1>Profile setup</h1>
      <label>Name <input value={name} onChange={(event) => setName(event.target.value)} /></label>

      <section className="panel">
        <h2>Describe what you sell</h2>
        <input value={sentence} onChange={(event) => setSentence(event.target.value)} placeholder="One sentence" />
        <button type="button" onClick={() => void describe()} disabled={busy}>Suggest a profile</button>
      </section>

      <section className="panel">
        <h2>Upload tenders you won</h2>
        <textarea value={csv} onChange={(event) => setCsv(event.target.value)} placeholder="123456-2026, 654321-2025" />
        <button type="button" onClick={() => void upload()} disabled={busy}>Read these notices</button>
      </section>

      <section className="panel">
        <h2>Start from a competitor</h2>
        <input list="winners" value={winner} onChange={(event) => setWinner(event.target.value)} placeholder="Winner name" />
        <datalist id="winners">{winners.map((item) => <option key={item} value={item} />)}</datalist>
        <button type="button" onClick={() => void fromWinner()} disabled={busy || !winner.trim()}>Load what they won</button>
      </section>

      <section className="panel">
        <h2>Draft</h2>
        <p>Suggested CPV codes stay off until you tick them.</p>
        {cpv.map((item) => (
          <label key={item.code} className={styles.checks}>
            <input
              type="checkbox"
              checked={item.on}
              onChange={(event) => setCpv((current) => current.map((entry) => entry.code === item.code ? { ...entry, on: event.target.checked } : entry))}
            />
            {item.code}{item.suggested ? ' (suggested)' : ''}
          </label>
        ))}
        <label>Add CPV <input onBlur={(event) => {
          const code = event.target.value.trim();
          if (code) setCpv((current) => [...current, { code, on: true, suggested: false }]);
          event.target.value = '';
        }} placeholder="72*" /></label>
        <label>Include terms <input value={includeTerms} onChange={(event) => setIncludeTerms(event.target.value)} /></label>
        <label>Exclude terms <input value={excludeTerms} onChange={(event) => setExcludeTerms(event.target.value)} /></label>
        <label>Countries <input value={countries} onChange={(event) => setCountries(event.target.value)} /></label>
        <label>Years <input type="number" value={years} onChange={(event) => setYears(Number(event.target.value) || 3)} /></label>
        <label>Minimum EUR value <input value={minValue} onChange={(event) => setMinValue(event.target.value)} placeholder="optional" /></label>
        <label>Maximum EUR value <input value={maxValue} onChange={(event) => setMaxValue(event.target.value)} placeholder="optional" /></label>
        <label>Contract nature
          <select value={nature} onChange={(event) => setNature(event.target.value as MarketProfile['contractNature'])}>
            <option value="all">all</option>
            <option value="services">services</option>
            <option value="supplies">supplies</option>
            <option value="works">works</option>
          </select>
        </label>
        <p>Categories: {categories.map((category) => category.label).join(', ')}</p>
        <button type="button" onClick={() => void check()} disabled={busy}>Check against TED</button>
        {preview ? (
          <div>
            {preview.items.map((item) => (
              <p key={`${item.kind}-${item.value}`}>
                {item.kind} {item.value}: {item.error ? item.error : item.count == null ? 'not published' : `${item.count} notices`}
                {item.removed != null ? ` · removes ${item.removed}` : ''}
              </p>
            ))}
            {preview.sample.error ? <pre className={styles.warn}>{preview.sample.error}</pre> : <p>Sample total: {preview.sample.total ?? 'not published'}</p>}
            <ul>{preview.sample.titles.map((title) => <li key={title}>{title}</li>)}</ul>
          </div>
        ) : null}
        <button className="primary-button" type="button" onClick={() => void confirm()} disabled={busy}>Save this profile</button>
      </section>
      {error ? <pre className={styles.warn}>{error}</pre> : null}
    </main>
  );
}

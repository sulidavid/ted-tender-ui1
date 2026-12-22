'use client';

import { useEffect, useState } from 'react';
import { divisionLabel } from '@/lib/intel/cpv-divisions';
import styles from '@/app/intel/intel.module.css';

type Industry = { division: string | null; notices: number; lots: number; valued: number; eur: number | null };
type Winner = { name: string; wins: number; shared: number };
type Buyer = { name: string; tenders: number; lots: number };
type Month = { month: string; total: number | null; ingested: number; status: string; error: string | null };
type Detail = {
  publicationNumber: string;
  publicationDate: string | null;
  buyerName: string | null;
  tedUrl: string | null;
  shared: number;
  title: string | null;
  lotId: string | null;
  division: string | null;
  valueEur: number | null;
  lotWinner: string | null;
};

type Picture = {
  months: Month[];
  coverage: { notices: number; lots: number; named_notices: number; valued_lots: number; eur: number | null };
  industries: Industry[];
  divisionOptions: { division: string; notices: number }[];
  winners: Winner[];
  buyers: Buyer[];
  countries: { code: string; notices: number }[];
  detail: Detail[];
};

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function euro(value: number | null): string {
  if (value == null) return 'not published';
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
}

function money(value: number | null, n: number): string {
  if (n < 1 || value == null) return 'not published';
  if (n < 10) return 'not enough data';
  return euro(value);
}

export default function YearScreen() {
  const [division, setDivision] = useState('');
  const [country, setCountry] = useState('');
  const [buyer, setBuyer] = useState('');
  const [winner, setWinner] = useState('');
  const [shared, setShared] = useState('');
  const [picture, setPicture] = useState<Picture | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (division) params.set('division', division);
    if (country) params.set('country', country);
    if (buyer) params.set('buyer', buyer);
    if (winner) params.set('winner', winner);
    if (shared) params.set('shared', shared);
    let stopped = false;
    let seq = 0;
    const load = () => {
      const id = ++seq;
      void fetch(`/api/year?${params.toString()}`)
        .then(async (response) => {
          const body = await response.json();
          if (stopped || id !== seq) return;
          if (!response.ok) setError(body.error ?? 'The picture could not be read.');
          else {
            setError(null);
            setPicture(body);
          }
        })
        .catch((reason: unknown) => {
          if (stopped || id !== seq) return;
          setError(reason instanceof Error ? reason.message : 'The picture could not be read.');
        });
    };
    load();
    const timer = setInterval(load, 20000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [division, country, buyer, winner, shared]);

  const loaded = picture?.months.filter((month) => month.status === 'done') ?? [];
  const loading = picture?.months.find((month) => month.status === 'loading');

  return (
    <main className={`page-shell ${styles.stack}`}>
      <header className={styles.top}>
        <div>
          <p className="eyebrow">2026</p>
          <h1>Awards published this year</h1>
          <p className={styles.meta}>One win is one company on one tender. A repeated name still counts once. Shared tenders stay in the list and are marked.</p>
        </div>
      </header>

      <section className={`panel ${styles.block}`}>
        <div className={styles.chips}>
          <label className={styles.fact}>Industry
            <select value={division} onChange={(event) => setDivision(event.target.value)}>
              <option value="">All</option>
              {(picture?.divisionOptions ?? []).map((row) => (
                <option key={row.division} value={row.division}>{row.division} {divisionLabel(row.division)}</option>
              ))}
            </select>
          </label>
          <label className={styles.fact}>Country
            <select value={country} onChange={(event) => setCountry(event.target.value)}>
              <option value="">All</option>
              {(picture?.countries ?? []).map((row) => <option key={row.code} value={row.code}>{row.code}</option>)}
            </select>
          </label>
          <label className={styles.fact}>Buyer
            <input value={buyer} onChange={(event) => setBuyer(event.target.value)} placeholder="Name" />
          </label>
          <label className={styles.fact}>Win type
            <select value={shared} onChange={(event) => setShared(event.target.value)}>
              <option value="">All</option>
              <option value="0">Sole</option>
              <option value="1">Shared</option>
            </select>
          </label>
          {winner ? <button className={styles.chip} type="button" onClick={() => setWinner('')}>{winner} ×</button> : null}
        </div>
        <p className={styles.meta}>
          {loaded.length} of 12 months loaded.
          {loading ? ` ${loading.month} is loading (${loading.ingested}${loading.total ? ` of ${loading.total}` : ''}).` : ''}
          {picture
            ? ` ${count(picture.coverage.notices ?? 0, 'tender', 'tenders')}, ${count(picture.coverage.lots ?? 0, 'lot', 'lots')}, ${count(picture.coverage.named_notices ?? 0, 'tender', 'tenders')} with a winner name.`
            : ''}
        </p>
      </section>
      {error ? <pre className={styles.errorBox}>{error}</pre> : null}

      <section className={styles.cards}>
        <article className={`panel ${styles.card}`}>
          <div className={styles.cardHead}><h2>Industries</h2></div>
          <p>Tenders published in 2026, grouped by the first two digits of the CPV code.</p>
          <ul className={styles.list}>
            {(picture?.industries ?? []).slice(0, 15).map((row) => (
              <li key={row.division ?? 'none'}>
                <div>
                  <button className={styles.linkish} type="button" onClick={() => setDivision(row.division ?? '')}>{divisionLabel(row.division)}</button>
                  <div className={styles.meta}>{row.notices} tenders · {row.lots} lots · euro total {money(row.eur, row.valued)} from {row.valued} lots</div>
                </div>
              </li>
            ))}
          </ul>
        </article>
        <article className={`panel ${styles.card}`}>
          <div className={styles.cardHead}><h2>Who wins</h2></div>
          <p>Companies named as a winner. Each tender counts once.</p>
          <ul className={styles.list}>
            {(picture?.winners ?? []).map((row) => (
              <li key={row.name}>
                <div>
                  <button className={styles.linkish} type="button" onClick={() => setWinner(row.name)}>{row.name}</button>
                  <div className={styles.meta}>{row.wins} tenders · {row.shared} shared</div>
                </div>
              </li>
            ))}
          </ul>
        </article>
      </section>

      <article className={`panel ${styles.card}`}>
        <div className={styles.cardHead}><h2>Who buys</h2></div>
        <ul className={styles.list}>
          {(picture?.buyers ?? []).map((row) => (
            <li key={row.name}>
              <div>
                <button className={styles.linkish} type="button" onClick={() => setBuyer(row.name)}>{row.name}</button>
                <div className={styles.meta}>{row.tenders} tenders · {row.lots} lots</div>
              </div>
            </li>
          ))}
        </ul>
      </article>

      {winner && picture?.detail.length ? (
        <article className={`panel ${styles.card}`}>
          <div className={styles.cardHead}><h2>{winner}</h2></div>
          <ul className={styles.list}>
            {picture.detail.map((row) => (
              <li key={`${row.publicationNumber}-${row.lotId}`}>
                <div>
                  {row.tedUrl ? <a href={row.tedUrl}>{row.title || row.publicationNumber}</a> : <span>{row.title || row.publicationNumber}</span>}
                  <div className={styles.meta}>
                    {row.publicationDate || 'not published'} · {row.buyerName || 'not published'} · {divisionLabel(row.division)}
                    {row.shared ? ' · shared' : ''} · {row.lotWinner ? `lot winner ${row.lotWinner}` : 'lot not assigned'}
                    {' · '}{euro(row.valueEur)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </article>
      ) : null}

      <p className={styles.meta}>Source: TED. Not a complete register. Counts use the publication date. A missing value stays unpublished.</p>
    </main>
  );
}

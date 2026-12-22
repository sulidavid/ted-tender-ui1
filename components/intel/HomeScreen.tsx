'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { figure, marketView, suggestions, type OpenTender } from '@/lib/intel/market-view';
import { lotKey } from '@/lib/intel/profile-types';
import styles from '@/app/intel/intel.module.css';
import { useMarket } from '@/components/intel/useMarket';

function money(value: number | null): string {
  if (value == null) return 'not published';
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
}

function pct(value: number | null, lots: number): string {
  if (lots < 10) return 'not enough data';
  return value == null ? 'not published' : `${value}%`;
}

export default function HomeScreen() {
  const market = useMarket();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [open, setOpen] = useState<OpenTender[]>([]);
  const [openTotal, setOpenTotal] = useState<number | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [category, setCategory] = useState('all');
  const [quartersOpen, setQuartersOpen] = useState(true);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!market.profile) return;
    void fetch('/api/intel/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: market.profile.id })
    })
      .then(async (response) => {
        const body = (await response.json()) as { tenders?: OpenTender[]; total?: number | null; error?: string };
        if (!response.ok) setOpenError(body.error ?? 'TED search failed');
        else {
          setOpen(body.tenders ?? []);
          setOpenTotal(typeof body.total === 'number' ? body.total : null);
        }
      })
      .catch((error: unknown) => setOpenError(error instanceof Error ? error.message : 'TED search failed'));
  }, [market.profile]);

  const view = useMemo(
    () => (market.profile ? marketView(market.rows, market.profile) : null),
    [market.profile, market.rows]
  );
  const changes = useMemo(
    () => (market.profile ? suggestions(market.rows, market.profile) : { include: [], exclude: [] }),
    [market.profile, market.rows]
  );

  async function ask() {
    if (!market.profile?.lastRunId || !question.trim()) return;
    setAskError(null);
    const response = await fetch('/api/intel/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run: market.profile.lastRunId, question })
    });
    const body = (await response.json()) as { answer?: string; error?: string };
    if (!response.ok) setAskError(body.error ?? 'The question failed.');
    else setAnswer(body.answer ?? null);
  }

  async function refresh() {
    if (!market.profile) return;
    setBusy(true);
    setMessage(null);
    const response = await fetch('/api/intel/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: market.profile.id })
    });
    const body = (await response.json()) as { error?: string; ingested?: number };
    setBusy(false);
    if (!response.ok) {
      setMessage(body.error ?? 'TED search failed');
      return;
    }
    setMessage(`Loaded ${body.ingested ?? 0} notices.`);
    await market.load(market.profile.id);
  }

  async function accept(kind: 'include' | 'exclude', term: string) {
    if (!market.profile) return;
    const next = { ...market.profile, ignoredSuggestions: market.profile.ignoredSuggestions.filter((item) => item !== term) };
    if (kind === 'include') next.includeTerms = [...next.includeTerms, term];
    else next.excludeTerms = [...next.excludeTerms, term];
    await market.save(next);
  }

  async function ignore(term: string) {
    if (!market.profile) return;
    await market.save({ ...market.profile, ignoredSuggestions: [...market.profile.ignoredSuggestions, term] });
  }

  if (market.loading) return <main className="page-shell">Loading the market profile.</main>;
  if (!market.profile) return <main className="page-shell">{market.error ?? 'No profile is stored.'}</main>;

  const profile = market.profile;
  const coverage = market.coverage;
  const low =
    coverage &&
    coverage.lots >= 10 &&
    [coverage.winnerPct, coverage.biddersPct, coverage.validValuePct, coverage.alignedPct].some((value) => value != null && value < 50);
  const categories = [...new Set((view?.quarters ?? []).flatMap((quarter) => quarter.categories.map((item) => item.category)))];

  const loaded = Boolean(profile.lastRunId);
  const openSlots = Math.max(0, 5 - Math.min(view?.ending.length ?? 0, 5));
  const facts = [
    profile.cpvCodes.length ? `CPV ${profile.cpvCodes.join(', ')}` : 'No CPV',
    profile.includeTerms.join(', ') || 'No terms',
    profile.countries.join(', ') || 'All countries',
    profile.contractNature,
    `${profile.dateFromYears} years`
  ];

  return (
    <main className={`page-shell ${styles.stack}`}>
      <header className={styles.top}>
        <div>
          <p className="eyebrow">Market</p>
          <h1>{profile.name}</h1>
          <div className={styles.chips}>
            {facts.map((fact) => <span key={fact} className={styles.fact}>{fact}</span>)}
          </div>
        </div>
        <div className={styles.topActions}>
          <Link className="secondary-button" href="/intel/setup">Edit</Link>
          <Link className="secondary-button" href="/intel/digest">Digest</Link>
          <button className="primary-button" type="button" onClick={() => void refresh()} disabled={busy}>{busy ? 'Refreshing' : 'Refresh'}</button>
        </div>
      </header>

      <form className={`panel ${styles.ask}`} onSubmit={(event) => { event.preventDefault(); void ask(); }}>
        <input id="ask" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask a question about this market" disabled={!loaded} />
        <button className="primary-button" type="submit" disabled={!loaded}>Ask</button>
      </form>
      {askError ? <pre className={styles.errorBox}>{askError}</pre> : null}
      {answer ? <section className={`panel ${styles.block}`}><p>{answer}</p></section> : null}

      <section className={styles.trust}>
        {[
          ['Winner', loaded ? pct(coverage?.winnerPct ?? null, coverage?.lots ?? 0) : '—'],
          ['Bidders', loaded ? pct(coverage?.biddersPct ?? null, coverage?.lots ?? 0) : '—'],
          ['Valid value', loaded ? pct(coverage?.validValuePct ?? null, coverage?.lots ?? 0) : '—'],
          ['Aligned', loaded ? pct(coverage?.alignedPct ?? null, coverage?.lots ?? 0) : '—']
        ].map(([label, value]) => (
          <article key={label} className={`panel ${styles.stat}`}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>
      <p className={styles.note}>
        <button className={styles.linkish} type="button" onClick={() => setHelp((value) => !value)}>What&apos;s this?</button>
        {loaded ? '' : ' Award notices have not been read yet. Refresh loads them.'}
      </p>
      {help ? (
        <p className={styles.note}>
          These are the shares of lots where TED published a winner name, a bidder count, a usable EUR value, and a winner list that lines up with the lots.
          {coverage ? ` ${coverage.notices} notices, ${coverage.lots} lots.` : ''}
        </p>
      ) : null}
      {low ? <p className={styles.note}>One or more of these shares is under 50%. TED did not publish that field on the other lots.</p> : null}
      {market.error ? <pre className={styles.errorBox}>{market.error}</pre> : null}

      {view ? (
        <section className={styles.cards}>
          <article className={`panel ${styles.card}`}>
            <div className={styles.cardHead}>
              <h2>Coming up</h2>
              <Link href="/intel/coming">See all</Link>
            </div>
            <p>
              {loaded
                ? `${view.ending.length} contracts end in the next 12 months.`
                : 'End dates appear after award notices are loaded.'}{' '}
              {openTotal ?? open.length} open tenders match this profile.
            </p>
            {openError ? <pre className={styles.errorBox}>{openError}</pre> : null}
            <ul className={styles.list}>
              {view.ending.slice(0, 5).map((lot) => (
                <li key={lotKey(lot.publicationNumber, lot.lotId)}>
                  <div>
                    <Link href={`/intel/lot/${encodeURIComponent(`${lot.publicationNumber}__${lot.lotId ?? ''}`)}`}>{lot.titleLot || lot.titleProc || lot.publicationNumber}</Link>
                    <div className={styles.meta}>{lot.end} · {lot.buyerName || 'not published'}</div>
                  </div>
                  <div className={styles.rowActions}>
                    <button className={styles.thumb} type="button" onClick={() => void market.rate(lot, true)}>Yes</button>
                    <button className={styles.thumb} type="button" onClick={() => void market.rate(lot, false)}>No</button>
                  </div>
                </li>
              ))}
              {open.slice(0, openSlots).map((tender) => (
                <li key={tender.publicationNumber}>
                  <div>
                    {tender.tedUrl ? <a href={tender.tedUrl}>{tender.title || tender.publicationNumber}</a> : <span>{tender.title || tender.publicationNumber}</span>}
                    <div className={styles.meta}>Deadline {tender.deadline || 'not published'}</div>
                  </div>
                </li>
              ))}
            </ul>
          </article>

          <article className={`panel ${styles.card}`}>
            <div className={styles.cardHead}>
              <h2>Who wins</h2>
              <Link href="/intel/winners">See all</Link>
            </div>
            <p>
              {!loaded
                ? 'Winners appear after award notices are loaded.'
                : view.winners[0]
                  ? `${view.winners[0].name} has ${view.winners[0].contracts} contracts.`
                  : 'No winner name is published on the aligned lots.'}
            </p>
            <ul className={styles.list}>
              {view.winners.slice(0, 5).map((winner) => (
                <li key={winner.name}>
                  <div>
                    <Link href={`/intel/winner/${winner.name.split('/').map(encodeURIComponent).join('/')}`}>{winner.name}</Link>
                    <div className={styles.meta}>
                      {winner.contracts} contracts · {winner.share == null ? 'not enough data' : `${winner.share}%`} · {winner.mainCategory ?? 'not published'}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {loaded ? <p className={styles.meta}>{view.notices} notices · {view.lots} lots</p> : null}
          </article>

          <article className={`panel ${styles.card}`}>
            <div className={styles.cardHead}>
              <h2>Who buys</h2>
              <Link href="/intel/buyers">See all</Link>
            </div>
            <p>
              {!loaded
                ? 'Buyers appear after award notices are loaded.'
                : view.buyers[0]
                  ? `${view.buyers[0].name} awarded ${view.buyers[0].contracts} contracts.`
                  : 'No buyer name is published.'}
            </p>
            <ul className={styles.list}>
              {view.buyers.slice(0, 5).map((buyer) => (
                <li key={buyer.name}>
                  <div>
                    <Link href={`/intel/buyer/${buyer.name.split('/').map(encodeURIComponent).join('/')}`}>{buyer.name}</Link>
                    <div className={styles.meta}>
                      {buyer.contracts} contracts · last award {buyer.lastAwardDate ?? 'not published'} · next renewal {buyer.nextRenewal ?? 'not published'}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </article>

          <article className={`panel ${styles.card}`}>
            <div className={styles.cardHead}>
              <h2>Size and competition</h2>
              <Link href="/intel/size">See all</Link>
            </div>
            {loaded ? (
              <>
                <p>
                  {view.size.enough ? `Median contract ${money(view.size.p50)}.` : 'Contract size: not enough data.'}{' '}
                  {view.bidders.enough ? `Median bidders ${view.bidders.median}.` : 'Bidder count: not enough data.'}
                </p>
                <p className={styles.meta}>
                  p25 {figure(money(view.size.p25), view.size.lots)} · median {figure(money(view.size.p50), view.size.lots)} · p75 {figure(money(view.size.p75), view.size.lots)} · n={view.size.lots}
                </p>
                <p className={styles.meta}>Median bidders {figure(String(view.bidders.median ?? ''), view.bidders.lots)} · n={view.bidders.lots}</p>
                <p className={styles.meta}>{view.size.notices} notices · {view.size.lots} lots with a valid non-framework EUR value</p>
              </>
            ) : (
              <p>Contract size appears after award notices are loaded.</p>
            )}
          </article>
        </section>
      ) : null}

      {changes.include.length || changes.exclude.length ? (
        <section className={`panel ${styles.block}`}>
          <h2>Suggested changes</h2>
          {changes.exclude.map((term) => (
            <p key={`x-${term}`}>
              Exclude “{term}” <button type="button" onClick={() => void accept('exclude', term)}>Accept</button>{' '}
              <button type="button" onClick={() => void ignore(term)}>Ignore</button>
            </p>
          ))}
          {changes.include.map((term) => (
            <p key={`i-${term}`}>
              Include “{term}” <button type="button" onClick={() => void accept('include', term)}>Accept</button>{' '}
              <button type="button" onClick={() => void ignore(term)}>Ignore</button>
            </p>
          ))}
        </section>
      ) : null}

      <section className={`panel ${styles.block}`}>
        <div className={styles.cardHead}>
          <h2>Tenders per quarter</h2>
          <button className={styles.linkish} type="button" onClick={() => setQuartersOpen((value) => !value)}>{quartersOpen ? 'Collapse' : 'Show'}</button>
        </div>
        {quartersOpen && view && loaded ? (
          <>
            <div className={styles.chips}>
              <button className={category === 'all' ? styles.chipOn : styles.chip} type="button" onClick={() => setCategory('all')}>All</button>
              {categories.map((item) => (
                <button key={item} className={category === item ? styles.chipOn : styles.chip} type="button" onClick={() => setCategory(item)}>{item}</button>
              ))}
            </div>
            <div className={styles.tableWrap}>
              <table>
                <tbody>
                  {view.quarters.map((quarter) => (
                    <tr key={quarter.quarter}>
                      <td>{quarter.quarter}</td>
                      <td>
                        {quarter.categories
                          .filter((item) => category === 'all' || item.category === category)
                          .map((item) => `${item.category}: ${item.lots} lots / ${item.notices} notices`)
                          .join(' · ') || 'not published'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
        {quartersOpen && !loaded ? <p className={styles.meta}>Quarters appear after award notices are loaded.</p> : null}
      </section>

      <p className={styles.meta}>
        Source: TED. Not a complete register. {market.runAt ? `Run ${market.runAt}.` : 'No award run yet.'}
      </p>
      {message ? <pre className={styles.errorBox}>{message}</pre> : null}
    </main>
  );
}

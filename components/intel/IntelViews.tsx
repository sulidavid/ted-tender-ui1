'use client';

import { useMemo, useState } from 'react';
import styles from '@/app/intel/intel.module.css';
import { RENEWAL_TARGET_CATEGORIES } from '@/lib/intel/categories';

type Pair = {
  buyer: string;
  winner: string;
  contracts: number;
  lots: number;
  firstAwardDate: string | null;
  lastAwardDate: string | null;
  publicationNumbers: string[];
  members: { publicationNumber: string; lotId: string | null; category: string }[];
};

type Renewal = {
  buyer: string | null;
  winner: string | null;
  endDate: string;
  monthsUntilEnd: number | null;
  framework: number | null;
  publicationNumber: string;
  lotId: string | null;
  category: string;
  title: string | null;
};

type Band = {
  label: string;
  lots: number;
  notices: number;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  reliable: boolean;
  publicationNumbers: string[];
};

type Spread = {
  publicationNumber: string;
  lotId: string | null;
  lowest: number;
  highest: number;
  currency: string | null;
  ratio: number;
  nTenders: number | null;
  category: string;
};

type Exclusion = {
  publicationNumber: string;
  lotId: string | null;
  buyer: string | null;
  winner: string | null;
  reasons: string[];
  category: string;
};

export type IntelViewData = {
  lots: number;
  notices: number;
  today: string;
  match: {
    lots: number;
    notices: number;
    matched: number;
    matchedNotices: number;
    noMatch: number;
    ambiguous: number;
    withEstimate: number;
  };
  customers: { lots: number; notices: number; pairs: Pair[] };
  renewals: { lots: number; notices: number; rows: Renewal[] };
  benchmarks: { lots: number; notices: number; byYear: Band[]; byDuration: Band[] };
  bidSpread: { lots: number; notices: number; rows: Spread[] };
  priceVsEstimate: {
    lots: number;
    notices: number;
    p25: number | null;
    p50: number | null;
    p75: number | null;
    reliable: boolean;
    publicationNumbers: string[];
  };
  criteria: {
    lots: number;
    notices: number;
    under30: number;
    under30Notices: number;
    under30PublicationNumbers: string[];
    from30to50: number;
    from30to50Notices: number;
    from30to50PublicationNumbers: string[];
    over50: number;
    over50Notices: number;
    over50PublicationNumbers: string[];
    publicationNumbers: string[];
  };
  exclusions: {
    lots: number;
    notices: number;
    framework: number;
    placeholder: number;
    missing: number;
    alignment: number;
    rows: Exclusion[];
  };
  categoryAssignment: { rule: number; llm: number; unclear: number };
};

function published(value: string | number | null | undefined): string {
  if (value == null || value === '') return 'not published';
  return String(value);
}

function money(value: number | null | undefined, currency = 'EUR'): string {
  if (value == null) return 'not published';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
}

function frameworkLabel(value: number | null): string {
  if (value == null) return 'not published';
  return value === 1 ? 'Yes' : 'No';
}

function coverage(have: number, lots: number, notices: number): string {
  return `${have} of ${lots} lots have this · ${notices} notices`;
}

function BandTable({ rows, onFocus }: { rows: Band[]; onFocus: (pubs: string[]) => void }) {
  if (!rows.length) return <p>not published</p>;
  return (
    <div className={styles.tableWrap}>
      <table>
        <thead>
          <tr>
            <th>Group</th>
            <th>Lots</th>
            <th>Notices</th>
            <th>p25</th>
            <th>Median</th>
            <th>p75</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td>{row.label}</td>
              <td>
                <button className={styles.linkish} type="button" onClick={() => onFocus(row.publicationNumbers)}>
                  {row.lots}
                </button>
              </td>
              <td>{row.notices}</td>
              <td>{money(row.p25)}</td>
              <td>{money(row.p50)}</td>
              <td>
                {money(row.p75)}
                {row.reliable ? null : <div className={styles.flag}>fewer than 10 lots, not reliable</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function lotKey(publicationNumber: string, lotId: string | null): string {
  return `${publicationNumber}|${lotId ?? ''}`;
}

export default function IntelViews({
  views,
  onFocus,
  allowedKeys,
  categoryOf,
  scoped
}: {
  views: IntelViewData;
  onFocus: (pubs: string[]) => void;
  allowedKeys: Set<string> | null;
  categoryOf: (publicationNumber: string, lotId: string | null) => string;
  scoped: {
    benchmarks: IntelViewData['benchmarks'];
    criteria: IntelViewData['criteria'];
    priceVsEstimate: IntelViewData['priceVsEstimate'];
  } | null;
}) {
  const benchmarks = scoped?.benchmarks ?? views.benchmarks;
  const criteria = scoped?.criteria ?? views.criteria;
  const priceVsEstimate = scoped?.priceVsEstimate ?? views.priceVsEstimate;
  const [renewalWindow, setRenewalWindow] = useState<'24' | 'all'>('24');
  const renewalRows = useMemo(
    () => views.renewals.rows.filter((row) => !allowedKeys || allowedKeys.has(lotKey(row.publicationNumber, row.lotId))),
    [allowedKeys, views.renewals.rows]
  );
  const renewals = useMemo(() => {
    if (renewalWindow === 'all') return renewalRows;
    return renewalRows.filter((row) => row.monthsUntilEnd != null && row.monthsUntilEnd >= 0 && row.monthsUntilEnd <= 24);
  }, [renewalWindow, renewalRows]);
  const targets = useMemo(
    () =>
      renewalRows
        .filter((row) => (RENEWAL_TARGET_CATEGORIES as readonly string[]).includes(categoryOf(row.publicationNumber, row.lotId)))
        .sort((a, b) => a.endDate.localeCompare(b.endDate)),
    [categoryOf, renewalRows]
  );
  const pairs = useMemo(() => {
    return views.customers.pairs
      .map((pair) => {
        const members = pair.members.filter((member) => !allowedKeys || allowedKeys.has(lotKey(member.publicationNumber, member.lotId)));
        if (allowedKeys && !members.length) return null;
        const publicationNumbers = [...new Set(members.map((member) => member.publicationNumber))];
        return { ...pair, members, lots: members.length, contracts: publicationNumbers.length, publicationNumbers };
      })
      .filter((pair): pair is NonNullable<typeof pair> => pair != null)
      .sort((a, b) => b.contracts - a.contracts || b.lots - a.lots);
  }, [allowedKeys, views.customers.pairs]);
  const spreadRows = useMemo(
    () => views.bidSpread.rows.filter((row) => !allowedKeys || allowedKeys.has(lotKey(row.publicationNumber, row.lotId))),
    [allowedKeys, views.bidSpread.rows]
  );
  const exclusionRows = useMemo(
    () => views.exclusions.rows.filter((row) => !allowedKeys || allowedKeys.has(lotKey(row.publicationNumber, row.lotId))),
    [allowedKeys, views.exclusions.rows]
  );
  const renewalNotices = new Set(renewals.map((row) => row.publicationNumber)).size;

  return (
    <>
      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Fields not charted</h2>
        <p className={styles.coverage}>
          Probe of 200 German SAP award notices, last 12 months. A field under 10% of lots is too sparse.
        </p>
        <ul>
          <li>estimated-value-lot: 26 of 317 lots (8.2%). Too sparse. Procedure estimates are stored only for a one-lot notice.</li>
          <li>framework-value-notice: 31 of 317 lots (9.8%). framework-maximum-value-lot: 19 of 317 (6%). Too sparse.</li>
          <li>Modification and completion fields on these award notices: 0 of 317 lots. Too sparse.</li>
        </ul>
      </section>

      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Customer list</h2>
        <p className={styles.coverage}>
          {pairs.reduce((sum, pair) => sum + pair.lots, 0)} of {views.lots} lots have this · {new Set(pairs.flatMap((pair) => pair.publicationNumbers)).size} notices. Contracts are distinct notices, not lots.
          Award dates are the winner decision date.
        </p>
        <div className={`${styles.tableWrap} ${styles.scroll}`}>
          <table>
            <thead>
              <tr>
                <th>Buyer</th>
                <th>Winner</th>
                <th>Contracts</th>
                <th>Lots</th>
                <th>First award date</th>
                <th>Last award date</th>
              </tr>
            </thead>
            <tbody>
              {pairs.map((row) => (
                <tr key={`${row.buyer}-${row.winner}`}>
                  <td>{row.buyer}</td>
                  <td>{row.winner}</td>
                  <td>
                    <button className={styles.linkish} type="button" onClick={() => onFocus(row.publicationNumbers)}>
                      {row.contracts}
                    </button>
                  </td>
                  <td>{row.lots}</td>
                  <td>{published(row.firstAwardDate)}</td>
                  <td>{published(row.lastAwardDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Renewals</h2>
        <p className={styles.coverage}>
          {coverage(renewalRows.length, views.lots, new Set(renewalRows.map((row) => row.publicationNumber)).size)}. End date is the published contract end, or the
          winner decision date plus a published duration in months or whole years. Rows without an end date are omitted.
        </p>
        <div className={styles.checks} style={{ marginBottom: 10 }}>
          <button className="secondary-button" type="button" onClick={() => setRenewalWindow('24')}>
            Ends in the next 24 months
          </button>
          <button className="secondary-button" type="button" onClick={() => setRenewalWindow('all')}>
            All known end dates
          </button>
        </div>
        <p className={styles.coverage}>
          {renewals.length} lots in this filter · {renewalNotices} notices
        </p>
        <div className={`${styles.tableWrap} ${styles.scroll}`}>
          <table>
            <thead>
              <tr>
                <th>Buyer</th>
                <th>Winner</th>
                <th>End date</th>
                <th>Months until end</th>
                <th>Framework</th>
                <th>Notice</th>
              </tr>
            </thead>
            <tbody>
              {renewals.map((row) => (
                <tr key={`${row.publicationNumber}-${row.lotId}`}>
                  <td>{published(row.buyer)}</td>
                  <td>{published(row.winner)}</td>
                  <td>{row.endDate}</td>
                  <td>{published(row.monthsUntilEnd)}</td>
                  <td>{frameworkLabel(row.framework)}</td>
                  <td>
                    <button className={styles.linkish} type="button" onClick={() => onFocus([row.publicationNumber])}>
                      {row.publicationNumber}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Renewal targets</h2>
        <p className={styles.coverage}>
          {targets.length} of {views.lots} lots have this · {new Set(targets.map((row) => row.publicationNumber)).size} notices.
          Application support, licence maintenance, and cloud hosting, and only where the end date is known.
        </p>
        <div className={`${styles.tableWrap} ${styles.scroll}`}>
          <table>
            <thead>
              <tr>
                <th>Buyer</th>
                <th>Winner</th>
                <th>Title</th>
                <th>End date</th>
                <th>Months to end</th>
                <th>Notice</th>
              </tr>
            </thead>
            <tbody>
              {targets.map((row) => (
                <tr key={`${row.publicationNumber}-${row.lotId}`}>
                  <td>{published(row.buyer)}</td>
                  <td>{published(row.winner)}</td>
                  <td>{published(row.title)}</td>
                  <td>{row.endDate}</td>
                  <td>{published(row.monthsUntilEnd)}</td>
                  <td>
                    <button className={styles.linkish} type="button" onClick={() => onFocus([row.publicationNumber])}>
                      {row.publicationNumber}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Price benchmarks</h2>
        <p className={styles.coverage}>
          {coverage(benchmarks.lots, views.lots, benchmarks.notices)}. Valid EUR values on aligned lots that TED
          marked as not a framework. No chart is drawn for a group under 10 lots.
        </p>
        <h3>By publication year</h3>
        <BandTable rows={benchmarks.byYear} onFocus={onFocus} />
        <h3>By duration</h3>
        <BandTable rows={benchmarks.byDuration} onFocus={onFocus} />
      </section>

      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Bid spread</h2>
        <p className={styles.coverage}>
          {coverage(spreadRows.length, views.lots, new Set(spreadRows.map((row) => row.publicationNumber)).size)}. Lowest and highest tender, same currency,
          after dropping values at or below 2, at or above 20 billion, and repeated-digit placeholders.
        </p>
        {spreadRows.length < 10 ? <p className={styles.flag}>fewer than 10 lots, not reliable</p> : null}
        <div className={`${styles.tableWrap} ${styles.scroll}`}>
          <table>
            <thead>
              <tr>
                <th>Notice</th>
                <th>Lot</th>
                <th>Lowest</th>
                <th>Highest</th>
                <th>Highest / lowest</th>
                <th>Bidders</th>
              </tr>
            </thead>
            <tbody>
              {spreadRows.map((row) => (
                <tr key={`${row.publicationNumber}-${row.lotId}`}>
                  <td>
                    <button className={styles.linkish} type="button" onClick={() => onFocus([row.publicationNumber])}>
                      {row.publicationNumber}
                    </button>
                  </td>
                  <td>{published(row.lotId)}</td>
                  <td>{money(row.lowest, row.currency ?? 'EUR')}</td>
                  <td>{money(row.highest, row.currency ?? 'EUR')}</td>
                  <td>{row.ratio.toFixed(2)}</td>
                  <td>{published(row.nTenders)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Price vs estimate</h2>
        <p className={styles.coverage}>
          {views.match.matched} of {views.match.lots} lots matched a contract notice ({views.match.matchedNotices} notices).{' '}
          {views.match.noMatch} no match, {views.match.ambiguous} ambiguous. {priceVsEstimate.lots} matched lots have both
          a valid EUR award value and a valid EUR estimate · {priceVsEstimate.notices} notices.
        </p>
        {priceVsEstimate.reliable ? (
          <p>
            Winning value / estimate:{' '}
            <button className={styles.linkish} type="button" onClick={() => onFocus(priceVsEstimate.publicationNumbers)}>
              p25 {priceVsEstimate.p25?.toFixed(2)} · median {priceVsEstimate.p50?.toFixed(2)} · p75{' '}
              {priceVsEstimate.p75?.toFixed(2)}
            </button>
          </p>
        ) : (
          <p className={styles.flag}>fewer than 10 lots, not reliable</p>
        )}
      </section>

      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Award criteria</h2>
        <p className={styles.coverage}>
          {coverage(criteria.lots, views.lots, criteria.notices)}. Price weight is the published percentage
          (per-exa) for a single price criterion. Points and mixed criteria are not converted.
        </p>
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th>Price weight</th>
                <th>Lots</th>
                <th>Notices</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Under 30</td>
                <td>
                  <button className={styles.linkish} type="button" onClick={() => onFocus(criteria.under30PublicationNumbers)}>
                    {criteria.under30}
                  </button>
                </td>
                <td>{criteria.under30Notices}</td>
              </tr>
              <tr>
                <td>30–50</td>
                <td>
                  <button className={styles.linkish} type="button" onClick={() => onFocus(criteria.from30to50PublicationNumbers)}>
                    {criteria.from30to50}
                  </button>
                </td>
                <td>{criteria.from30to50Notices}</td>
              </tr>
              <tr>
                <td>Over 50</td>
                <td>
                  <button className={styles.linkish} type="button" onClick={() => onFocus(criteria.over50PublicationNumbers)}>
                    {criteria.over50}
                  </button>
                </td>
                <td>{criteria.over50Notices}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel filters-panel" style={{ marginTop: 14 }}>
        <h2>Framework and placeholder</h2>
        <p className={styles.coverage}>
          {coverage(exclusionRows.length, views.lots, new Set(exclusionRows.map((row) => row.publicationNumber)).size)} are outside the price benchmark.
          Framework {exclusionRows.filter((row) => row.reasons.includes('framework')).length}, placeholder{' '}
          {exclusionRows.filter((row) => row.reasons.includes('placeholder')).length}, missing{' '}
          {exclusionRows.filter((row) => row.reasons.includes('missing')).length}, alignment{' '}
          {exclusionRows.filter((row) => row.reasons.includes('alignment')).length}. A lot can have more than one reason.
        </p>
        <div className={`${styles.tableWrap} ${styles.scroll}`}>
          <table>
            <thead>
              <tr>
                <th>Notice</th>
                <th>Lot</th>
                <th>Buyer</th>
                <th>Winner</th>
                <th>Why excluded</th>
              </tr>
            </thead>
            <tbody>
              {exclusionRows.map((row) => (
                <tr key={`${row.publicationNumber}-${row.lotId}-${row.reasons.join('-')}`}>
                  <td>
                    <button className={styles.linkish} type="button" onClick={() => onFocus([row.publicationNumber])}>
                      {row.publicationNumber}
                    </button>
                  </td>
                  <td>{published(row.lotId)}</td>
                  <td>{published(row.buyer)}</td>
                  <td>{published(row.winner)}</td>
                  <td>{row.reasons.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

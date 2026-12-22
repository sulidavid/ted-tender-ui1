# Handoff: 2026 awards page and outreach

Written 22 December 2026. Use this to pick the work up later.

The 2026 award data is loaded. `/year` exists. The outreach mail is drafted for German IT services. The next step is filling that mail for each firm, including five current open tenders. Nothing has been sent. Nothing in this handoff has been committed.

## What was built

`/year` is separate from `/intel` and from the tender explorer. Leave `lib/ted.ts`, `app/page.tsx`, and the explorer API alone.

The page shows award notices TED published in 2026. Filters: industry (first two CPV digits), buyer country, buyer, sole or shared, and winner.

Main files:

- `app/year/page.tsx`
- `components/year/YearScreen.tsx`
- `app/api/year/route.ts`
- `lib/intel/year-load.ts`
- `lib/intel/year-view.ts`
- `lib/intel/cpv-divisions.ts`
- `scripts/load-year.ts`
- Year tables are created in `lib/intel/db.ts`: `year_notices`, `year_lots`, `year_months`

The year was loaded from the TED Search API, one month at a time, award notices only (`can-standard`, `can-social`, `can-desg`, `can-tran`), slim rows in `data/intel.db`. That database is gitignored.

All 12 months finished: **358,937** notices. December stops at **16 December 2026** (18,829 notices).

```bash
npx tsx scripts/load-year.ts
```

Finished months are skipped. Pass a month to load only that month. A finished month is loaded again only with `--reload`, and that deletes the month first.

Counting rules on this page:

- One win is one company on one tender. A repeated name still counts once.
- Several companies on the same tender each get a win, marked shared.
- Lots are the breakdown, not extra wins. A lot winner is shown only when the name list lines up with the lots.
- No winner name means the notice stays out of the ranking.
- A missing value stays unpublished. Euro totals use only lots with a valid value published in EUR.
- Do not apply the `/intel` alignment wipe to this page. A missing decision date does not remove a win. Do not substitute the publication date for the decision date.

## What the page numbers mean

On the German IT-services view (CPV 72, buyer country DEU):

- **2,039 tenders** and **2,554 lots** are the full slice.
- **348** is only the lots inside the euro total.
- Of the other lots, 1,881 have no stored value and 325 have a rejected value (2 or less, 20 billion or more, or a repeated-digit placeholder).

Those 2,039 are award notices published in 2026. **1,873** name a winner. **166** name none.

Who wins shows the top **25** names. The raw slice has **1,489** winner-name strings.

## Sales idea

The offer is a weekly mail of open tenders that match a company’s own wins. If a model writes the mail later, it should only turn a fact sheet into prose. The numbers have to be calculated first.

What the data can support:

- Share inside one industry and one country. EU-wide IT services is too wide: the top name had 108 of 15,866 awards.
- Competitor counts in that same slice.
- Overlap: other awards at a buyer they already won with, in a CPV class they already won. That is a match, not a win probability. TED does not show who bid and lost.
- Open tenders from a separate TED search (`cn-standard`, `cn-social`). The year tables are awards only.

What it cannot support: “you won 10% of procurements,” “competitors got the other 90%,” or “you had a high chance of winning another X%.”

## adesso example

Before name merging, adesso SE was on 49 of 1,873 German IT-services awards, second behind Telekom Deutschland GmbH (52). The stricter overlap was 70: same buyer, and a CPV class they had won other than the generic code 7200. Matching on CPV alone was too loose. The clean story was the DAK software-development lots published on 13 February, where adesso was named on some lots and not on others.

The mail chosen for this outreach is the German template signed Maria: rank, award count, the names around them, the overlap count, four free Mondays, and an offer to send five open tenders.

## The eight firms, after name normalization

Normalization across that slice: lowercase, drop GmbH, AG, SE, KG, `& Co.`, oHG and mbH, drop punctuation, collapse spaces, and fold obvious typos. After that the slice has **1,401** firms. A notice counts once per firm.

This normalization is not in the app. `/year` still counts raw TED strings. The figures below were calculated outside the page.

| Firma | Platz | Zuschläge | geteilt | strenger Überlapp | inkl. 7200 |
|---|---:|---:|---:|---:|---:|
| Bechtle GmbH | 3 | 30 | 4 | 45 | 124 |
| SoftwareONE Deutschland GmbH | 7 | 19 | 1 | 28 | 184 |
| Titanom Solutions GmbH | 9 | 16 | 3 | 9 | 123 |
| Materna Information & Communications SE | 9 | 16 | 5 | 35 | 155 |
| DYNACON GmbH | 14 | 14 | 1 | 0 | 17 |
| msg systems ag | 22 | 12 | 8 | 5 | 83 |
| B1 Systems GmbH | 28 | 10 | 0 | 13 | 60 |
| d-fine GmbH | 31 | 9 | 8 | 17 | 49 |

The strict overlap is the same rule as the 70 in the adesso mail: another award in this slice, a buyer the firm has already won with, and a CPV class the firm has already won, leaving out 7200.

adesso is on 50 after merging `Adesso SE`. Telekom stays at 52.

Spellings that merged:

- Bechtle GmbH: Bechtle GmbH (17), Bechtle GmbH & Co. KG (8), Bechtle (2), Bechtle AG (2), Bechtle GmbH & Co.KG (1)
- SoftwareONE Deutschland GmbH: SoftwareONE Deutschland GmbH (10), SoftwareONE Deutschland (6), SoftwareOne Deutschland GmbH (3)
- Materna Information & Communications SE: Materna Information & Communications SE (14), Materna Information &Communicatios SE (1), Materna GmbH Information & Communications (1)
- msg systems ag: msg systems ag (10), msg systems AG (1), msg systems (1)

Bechtle strings that still name a Systemhaus, a city, or a division stayed separate, because those words remain after the rule. Each of those strings has 1 award in this slice.

DYNACON has only CPV 7200 and one buyer, so the strict overlap is 0.

## Challenges

- Winner names are a flat TED list, repeated and not tied to a lot. Ranking uses unique names per notice. Lot assignment stays strict.
- The same firm appears under several spellings. Merging changes rank.
- CPV 7200 is a generic bucket. Using it as “same service” marks most of the slice as similar.
- Many lots have no usable euro value. Framework ceilings can repeat on every lot.
- Open-tender search returns dynamic purchasing systems and deadlines that are already too close. The five tenders need a current search, a deadline at least about a week out, and a title check.
- TED has no email address. Contact finding is a separate step.
- December is only loaded through 16 December.
- The first name-normalization pass stripped `co` from inside words, so `Communications` became `mmunications`. The table above uses the corrected rule.
- The dev server on port 3000 stopped on 22 December after a Turbopack cache error. It was not running when this note was written.

## Still open

- Pull five current open tenders for each of the eight firms, plus adesso.
- Decide whether Bechtle Systemhaus names should be merged by hand.
- Find a real recipient for each mail.
- Put name merging into the app only if `/year` itself should use it.
- `data/intel.db` is local and gitignored. A fresh clone needs the year load again.

// Token Radar — radar-5 model (written fresh for token-radar-01, 2026-12-09;
// v6 2026-12-11: peer odds refitted on the dated peers that could rank or
// already record a token).
//
// The board ranks the pre-token protocols the snapshot can see, by the expected value
// of their launch: a fitted token value times the peers' odds that a protocol like
// this one records a token at all. Every number below is fitted from the snapshot's
// own figures; no protocol name is ever special-cased.
//
//   value curve  log10(market cap) = a + b * log10(TVL) + c * log10(chains + 1),
//                Huber-robust, fitted on the 94 priced comps — the live-token
//                protocols whose tokens trade in the same regime as the board
//                (bridges, CEX, liquid staking and restaking tokens are priced
//                in another regime and are set aside, not fitted on). A term
//                stays in the curve only if it lowers the held-out miss on BOTH
//                held-out tests (leave-one-out and an expanding walk-forward
//                over listing dates). Of the terms tried — category, 7-day
//                growth, no-token age, chain count, a size bend and a placebo —
//                only the chain count survives both tests.
//                (v5 tried capping the chain count at three chains so a
//                nine-chain giant would not be marked down for being
//                multi-chain. It failed honestly: refit consistently, the
//                capped term improves the leave-one-out miss (x3.19 vs x3.39)
//                but WORSENS the walk-forward (x2.22 vs x2.16), so the ladder
//                drops it and the curve stays exactly v2's. The giants'
//                fitted values barely move under a consistent capped refit —
//                the coefficient absorbs the cap — so there is no board gain
//                to buy with a worse walk-forward. The cap is NOT in v5.)
//   peer odds    P(records a token | years listed, size, 7-day growth,
//                category offset, a same-brand sibling already recording a
//                token, brand size), a logistic fit on the 518 dated peers
//                that could rank or already record a token (327 record one).
//                Bridges, CEX and staking forms are not peers a board row
//                could become, and undated rows carry no age record, so
//                neither trains the odds. Each term stays only if it
//                improves BOTH held-out tests (ten-fold cross-validation
//                and a walk-forward over listing dates); the sibling term
//                is the single biggest lift, and a placebo (another
//                protocol's growth) is fitted and rejected. The category
//                offset is the category's token rate as a shrunken
//                log-odds difference from the peer base rate, read from
//                the training peers only in every held-out test. The odds
//                are the peers' cross-sectional record, not a promise that
//                a token is coming.
//   expected     implied_value_usd = fitted_value_usd * odds, rounded to whole
//                dollars. The board ranks by this expected value; the fitted
//                value and the odds are shown beside it so a reader can see
//                which half of the number is doing the work.
//   farm plans   Pro-rata economics: a ticket of $5,000 over 12 weeks earns the
//                farmer (ticket / TVL) of the drop — the drop is 7.5% of the
//                expected launch value by default. Gas is six transactions at
//                the protocol's cheapest chain's typical fee; the T-bill carry
//                (4% a year on the ticket) is a separate hurdle, not hidden in
//                the net. A row is FARM only if it clears both the T-bill carry
//                and $25 an hour; MARGINAL if its net of fees is positive;
//                SKIP if it never covers its fees.
//   validation   The peers are split two ways and every term is tested on both.
//                The dashboard prints the whole ladder — what was tried, what
//                survived, what was rejected — so a reader can check the work
//                instead of taking it on trust. The dashboard also refits the
//                curve and the odds in the browser, from the same snapshot
//                figures, and checks the recomputed board against board.json.
//
// The snapshot carries no ranking, no implied value and no farm plan. Deriving them
// is this file's work. A protocol "records no token" in the snapshot is never
// written as "has no token": DefiLlama's record is not proof.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-5';

/** Deterministic PRNG (mulberry32) so two runs of main.ts write the same bytes. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable 32-bit hash of a string, for the deterministic held-out splits. */
export function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const DAY_MS = 86_400_000;

/** Whole days from `listedAt` to `asOf`; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether the snapshot records no token at all for this protocol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The watchlist's exclusion rules, as the snapshot's ten fields can state them. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);
const EXCHANGE_NAME = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * Whether the board may rank this protocol: pre-token, and not a wrapped, staked or
 * bridged product of a token that already trades, by the watchlist's own rule. The
 * snapshot carries no parentProtocol field, so a protocol DefiLlama ties to a parent
 * can still pass here; the ledger says so.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_NAME.test(p.name)
  );
}

/**
 * The priced comps the value curve is fitted on: a token with a market cap and a
 * TVL, in a category priced in the same regime as the board. Bridge, CEX, liquid
 * staking and restaking tokens trade in another regime — their multiples are not
 * the board's multiples — so they are set aside, never fitted on.
 */
export function pricedComps(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) =>
      p.mcap_usd !== null &&
      p.mcap_usd > 0 &&
      p.tvl_usd > 0 &&
      !EXCLUDED_CATEGORIES.has(p.category ?? ''),
  );
}

/** The live-token peers, for the dashboard's scatter (all 128 with a cap and a TVL). */
export function livePeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
}

/** The peers the odds are fitted on: dated, and either rankable or already
 * recording a token — the record a board row is read against. */
export function oddsPeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => p.listed_at !== null && (isRankable(p) || !isPreToken(p)),
  );
}

export interface SizeCurve {
  /** Full coefficient vector, in curveDesign order for `terms`. */
  beta: number[];
  /** The terms this curve kept, in the order the ladder added them. */
  terms: CurveTerm[];
  catAdj: Record<string, number>;
  medLnAge: number;
  /** Residual spread in dex (log10), for the dashboard's honesty line. */
  residSd: number;
  n: number;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

/** Weighted least squares by the normal equations, small dense solve. */
export function wls(x: number[][], y: number[], w: number[] | null): number[] {
  const d = x[0]!.length;
  const a: number[][] = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const b: number[] = new Array<number>(d).fill(0);
  for (let i = 0; i < x.length; i++) {
    const wi = w === null ? 1 : w[i]!;
    for (let j = 0; j < d; j++) {
      b[j]! += wi * x[i]![j]! * y[i]!;
      for (let k = 0; k < d; k++) a[j]![k]! += wi * x[i]![j]! * x[i]![k]!;
    }
  }
  for (let c = 0; c < d; c++) {
    let piv = c;
    for (let r = c + 1; r < d; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[piv]![c]!)) piv = r;
    const tmpRow = a[c]!;
    a[c] = a[piv]!;
    a[piv] = tmpRow;
    const tmpB = b[c]!;
    b[c] = b[piv]!;
    b[piv] = tmpB;
    for (let r = 0; r < d; r++) {
      if (r === c) continue;
      const f = a[r]![c]! / a[c]![c]!;
      for (let k = 0; k < d; k++) a[r]![k]! -= f * a[c]![k]!;
      b[r]! -= f * b[c]!;
    }
  }
  return b.map((v, i) => v / a[i]![i]!);
}

/** Design row for the curve: [1, log10 TVL, log10(chains+1), ...extra terms]. */
export type CurveTerm = 'cat' | 'growth' | 'lnAge' | 'logCh' | 'bend' | 'placebo';

export function curveDesign(
  p: SnapshotProtocol,
  asOf: string,
  terms: CurveTerm[],
  catAdj: Record<string, number>,
  medLnAge: number,
  placebo: Map<string, number>,
): number[] {
  const row: number[] = [1, Math.log10(Math.max(1, p.tvl_usd))];
  for (const t of terms) {
    if (t === 'cat') row.push(catAdj[p.category ?? 'null'] ?? 0);
    else if (t === 'growth')
      row.push(p.change_7d === null ? 0 : Math.min(30, Math.max(-30, p.change_7d)) / 100);
    else if (t === 'lnAge') {
      const a = ageDays(asOf, p.listed_at);
      row.push(a === null ? medLnAge : Math.log1p(a / 365));
    } else if (t === 'logCh') row.push(Math.log10(p.chains.length + 1));
    else if (t === 'bend') row.push(Math.log10(Math.max(1, p.tvl_usd)) ** 2);
    else if (t === 'placebo') row.push(placebo.get(p.slug) ?? 0);
  }
  return row;
}

/**
 * Huber-robust log-log fit of market cap on TVL, with the extra terms in `terms`.
 * The Huber weights come from the size-only fit (three reweighting rounds past
 * 1.345 robust sigmas); the full fit is the weighted least squares under those
 * weights. The category adjustment, when used, is the median residual per
 * category from the size-only fit, shrunk by n/(n+5). Deterministic.
 */
export function fitCurve(
  peers: SnapshotProtocol[],
  asOf: string,
  terms: CurveTerm[],
  placebo: Map<string, number>,
): { beta: number[]; catAdj: Record<string, number>; medLnAge: number; residSd: number } {
  const xs = peers.map((p) => [1, Math.log10(Math.max(1, p.tvl_usd))]);
  const ys = peers.map((p) => Math.log10(p.mcap_usd!));
  let beta = wls(xs, ys, null);
  let w: number[] | null = null;
  for (let round = 0; round < 3; round++) {
    const res = xs.map((row, i) => ys[i]! - row.reduce((t, v, j) => t + v * beta[j]!, 0));
    const sigma = 1.4826 * median(res.map((r) => Math.abs(r - median(res))));
    if (sigma <= 0) break;
    const k = 1.345 * sigma;
    w = res.map((r) => (Math.abs(r) <= k ? 1 : k / Math.abs(r)));
    beta = wls(xs, ys, w);
  }
  const catAdj: Record<string, number> = {};
  if (terms.includes('cat')) {
    const res = xs.map((row, i) => ys[i]! - row.reduce((t, v, j) => t + v * beta[j]!, 0));
    const byCat = new Map<string, number[]>();
    peers.forEach((p, i) => {
      const c = p.category ?? 'null';
      const arr = byCat.get(c) ?? [];
      arr.push(res[i]!);
      byCat.set(c, arr);
    });
    for (const [c, rs] of byCat) {
      if (rs.length >= 3) catAdj[c] = median(rs) * (rs.length / (rs.length + 5));
    }
  }
  const lnAges = peers
    .map((p) => ageDays(asOf, p.listed_at))
    .filter((a): a is number => a !== null)
    .map((a) => Math.log1p(a / 365));
  const medLnAge = median(lnAges);
  const fullBeta = wls(
    peers.map((p) => curveDesign(p, asOf, terms, catAdj, medLnAge, placebo)),
    ys,
    w,
  );
  const fullRes = peers.map(
    (p, i) =>
      ys[i]! -
      curveDesign(p, asOf, terms, catAdj, medLnAge, placebo).reduce(
        (t, v, j) => t + v * fullBeta[j]!,
        0,
      ),
  );
  const residSd = Math.sqrt(fullRes.reduce((t, r) => t + r * r, 0) / Math.max(1, fullRes.length));
  return { beta: fullBeta, catAdj, medLnAge, residSd };
}

/** The log10 residuals of one curve on one set of peers, for predictive bands. */
export function curveResiduals(
  peers: SnapshotProtocol[],
  curve: { beta: number[]; catAdj: Record<string, number>; medLnAge: number },
  asOf: string,
  terms: CurveTerm[],
): number[] {
  return peers.map(
    (p) =>
      Math.log10(p.mcap_usd!) -
      curveDesign(p, asOf, terms, curve.catAdj, curve.medLnAge, new Map()).reduce(
        (t, v, j) => t + v * curve.beta[j]!,
        0,
      ),
  );
}
export function fitSizeCurve(
  peers: SnapshotProtocol[],
  asOf: string,
  terms: CurveTerm[],
): SizeCurve {
  const { beta, catAdj, medLnAge, residSd } = fitCurve(peers, asOf, terms, new Map());
  return { beta, terms: [...terms], catAdj, medLnAge, residSd, n: peers.length };
}

/** The fitted token value for one protocol under the curve, before odds. */
export function fittedValue(p: SnapshotProtocol, curve: SizeCurve, asOf: string): number {
  const row = curveDesign(p, asOf, curve.terms, curve.catAdj, curve.medLnAge, new Map());
  const logFit = row.reduce((t, v, j) => t + v * curve.beta[j]!, 0);
  return Math.pow(10, logFit);
}

/** The curve's size slope and its fitted multiple at $100M TVL, for display. */
export function curveSummary(curve: SizeCurve): { slope: number; multipleAt100m: number; intercept: number } {
  const slope = curve.beta[1]!;
  const intercept = curve.beta[0]!;
  return { slope, intercept, multipleAt100m: Math.pow(10, intercept + slope * 8 - 8) };
}

/** Median absolute multiplicative miss: median(actual / predicted) folded to >= 1. */
export function medianMiss(actual: number[], predicted: number[]): number {
  const ratios = actual.map((a, i) => {
    const r = a / Math.max(1, predicted[i]!);
    return r >= 1 ? r : 1 / r;
  });
  return median(ratios);
}

/** The placebo: another protocol's 7-day growth, by slug order — noise by design. */
export function placeboGrowth(peers: SnapshotProtocol[]): Map<string, number> {
  const ordered = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const out = new Map<string, number>();
  ordered.forEach((p, i) => {
    const q = ordered[(i + 1) % ordered.length]!;
    out.set(p.slug, q.change_7d === null ? 0 : Math.min(30, Math.max(-30, q.change_7d)) / 100);
  });
  return out;
}

// ---------------------------------------------------------------------------
// Peer odds: P(records a token | the peers' record), logistic, fitted on all
// 518 dated peers by plain gradient descent. Deterministic, no libraries.
// ---------------------------------------------------------------------------

/** The odds candidates, in the order the ladder tries them. A term is kept only
 *  if adding it lowers the Brier score on BOTH held-out tests (ten-fold
 *  cross-validation and the walk-forward over listing dates); the selection
 *  runs inside the build, so the dashboard shows what the code itself measured. */
export const ODDS_CANDIDATES = [
  'yearsAge',
  'lnTvl',
  'growthPp',
  'catOff',
  'sibAny',
  'yieldFam',
  'logChains',
  'brandSize',
  'lnAge',
  'catRate',
  'growth',
  'chainRate',
  'namedChain',
  'mainChainRate',
  'ageBend',
  'tvlPerChain',
  'sizeAge',
  'catTvl',
  'placebo',
] as const;
export type OddsTerm = (typeof ODDS_CANDIDATES)[number];

/** The peer context a term is read against: token rates by category, by chain and by brand. */
export interface OddsContext {
  prior: number;
  categoryRates: Record<string, number>;
  chainRates: Record<string, number>;
  brandRates: Record<string, number>;
  brandSizes: Record<string, number>;
  /** Category log-odds offset from the prior, shrunk with 5 pseudo-counts. */
  categoryOffsets: Record<string, number>;
  /** Same-brand token counts in the context set, for the sibling term. */
  brandTokenCounts: Record<string, number>;
}

/** First word of the name, lower-cased: the brand a protocol's products share. */
export function brandOf(p: SnapshotProtocol): string {
  return p.name.split(/[\s-]/)[0]!.toLowerCase();
}

function shrunk(withToken: number, n: number, prior: number, pseudo: number): number {
  return (withToken + pseudo * prior) / (n + pseudo);
}

/**
 * Token rates from one set of protocols only — the training set, never the test
 * set, so a held-out number is honestly held out. Category and chain rates are
 * shrunk toward the prior with 5 pseudo-counts; a brand's rate with 2, and a
 * brand with a single product carries the prior (one product cannot rate itself).
 */
export function oddsContext(protocols: SnapshotProtocol[]): OddsContext {
  let prior = 0;
  const cat = new Map<string, [number, number]>();
  const ch = new Map<string, [number, number]>();
  const br = new Map<string, [number, number]>();
  for (const p of protocols) {
    const has = isPreToken(p) ? 0 : 1;
    prior += has;
    const c = p.category ?? 'null';
    const s = cat.get(c) ?? [0, 0];
    s[1] += 1;
    s[0] += has;
    cat.set(c, s);
    for (const cn of p.chains) {
      const t = ch.get(cn) ?? [0, 0];
      t[1] += 1;
      t[0] += has;
      ch.set(cn, t);
    }
    const k = brandOf(p);
    const u = br.get(k) ?? [0, 0];
    u[1] += 1;
    u[0] += has;
    br.set(k, u);
  }
  prior /= Math.max(1, protocols.length);
  const categoryRates: Record<string, number> = {};
  for (const [c, [t, n]] of cat) categoryRates[c] = shrunk(t, n, prior, 5);
  const chainRates: Record<string, number> = {};
  for (const [c, [t, n]] of ch) chainRates[c] = shrunk(t, n, prior, 5);
  const brandRates: Record<string, number> = {};
  const brandSizes: Record<string, number> = {};
  for (const [k, [t, n]] of br) {
    brandSizes[k] = n;
    brandRates[k] = n <= 1 ? prior : shrunk(t, n, prior, 2);
  }
  const categoryOffsets: Record<string, number> = {};
  for (const [c, [t, n]] of cat) {
    const r = shrunk(t, n, prior, 5);
    categoryOffsets[c] = Math.log(r / (1 - r)) - Math.log(prior / (1 - prior));
  }
  const brandTokenCounts: Record<string, number> = {};
  for (const [k, [t]] of br) brandTokenCounts[k] = t;
  return { prior, categoryRates, chainRates, brandRates, brandSizes, categoryOffsets, brandTokenCounts };
}

export interface OddsModel {
  /** Feature means and scales, in `terms` order. */
  means: number[];
  scales: number[];
  /** Weights, intercept first. */
  weights: number[];
  /** Median age in years, used where listed_at is null. */
  medianAgeYears: number;
  /** The terms this model kept, in the order the ladder added them. */
  terms: OddsTerm[];
  context: OddsContext;
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

/** One protocol's odds features, in `terms` order. The placebo term reads another
 *  protocol's 7-day growth out of `placebo`, when it is supplied. */
export function oddsFeatures(
  p: SnapshotProtocol,
  asOf: string,
  medianAgeYears: number,
  ctx: OddsContext,
  terms: OddsTerm[],
  placebo?: Map<string, number>,
  selfInContext = false,
): number[] {
  const age = ageDays(asOf, p.listed_at);
  const ageYears = age === null ? medianAgeYears : age / 365;
  const lnAge = Math.log1p(ageYears);
  const lnTvl = Math.log10(Math.max(1, p.tvl_usd));
  const growth = p.change_7d === null ? 0 : Math.min(30, Math.max(-30, p.change_7d)) / 100;
  const logChains = Math.log10(p.chains.length + 1);
  const chainRate =
    p.chains.length === 0
      ? ctx.prior
      : p.chains.reduce((t, c) => t + (ctx.chainRates[c] ?? ctx.prior), 0) / p.chains.length;
  const brandRate = ctx.brandRates[brandOf(p)] ?? ctx.prior;
  const brandSize = Math.log1p((ctx.brandSizes[brandOf(p)] ?? 1) - 1);
  const namedChain = p.chains.some((c) => p.name.toLowerCase().includes(c.toLowerCase())) ? 1 : 0;
  const mainChainRate =
    p.chains.length === 0 ? ctx.prior : (ctx.chainRates[p.chains[0]!] ?? ctx.prior);
  const sibTokens =
    (ctx.brandTokenCounts[brandOf(p)] ?? 0) - (selfInContext && !isPreToken(p) ? 1 : 0);
  const all: Record<OddsTerm, number> = {
    yearsAge: ageYears,
    growthPp: p.change_7d === null ? 0 : Math.min(30, Math.max(-30, p.change_7d)),
    catOff: ctx.categoryOffsets[p.category ?? 'null'] ?? 0,
    sibAny: sibTokens > 0 ? 1 : 0,
    yieldFam: /yield|curator|allocator|basis|farm/i.test(p.category ?? '') ? 1 : 0,
    lnAge,
    catRate: ctx.categoryRates[p.category ?? 'null'] ?? ctx.prior,
    growth,
    logChains,
    chainRate,
    brandRate,
    namedChain,
    lnTvl,
    noDate: age === null ? 1 : 0,
    ageBend: lnAge * lnAge,
    mainChainRate,
    brandSize,
    tvlPerChain: lnTvl - logChains,
    sizeAge: lnTvl * lnAge,
    catTvl: (ctx.categoryRates[p.category ?? 'null'] ?? ctx.prior) * lnTvl,
    placebo: placebo?.get(p.slug) ?? 0,
  };
  return terms.map((t) => all[t]);
}

/** Logistic fit by gradient descent: L2 1.0, 1000 steps, fixed step. Deterministic. */
export function fitLogit(
  features: number[][],
  target: number[],
  steps = 1000,
): { means: number[]; scales: number[]; weights: number[] } {
  const n = features.length;
  const d = features[0]!.length;
  const means = features[0]!.map((_, j) => features.reduce((t, f) => t + f[j]!, 0) / n);
  const scales = features[0]!.map((_, j) => {
    const m = means[j]!;
    const sd = Math.sqrt(features.reduce((t, f) => t + (f[j]! - m) ** 2, 0) / n);
    return sd > 1e-9 ? sd : 1;
  });
  const z = features.map((f) => f.map((v, j) => (v - means[j]!) / scales[j]!));
  const w: number[] = new Array<number>(d + 1).fill(0);
  const lr = 0.3;
  for (let step = 0; step < steps; step++) {
    const grad: number[] = new Array<number>(d + 1).fill(0);
    for (let i = 0; i < n; i++) {
      let zz = w[0]!;
      for (let j = 0; j < d; j++) zz += w[j + 1]! * z[i]![j]!;
      const err = sigmoid(zz) - target[i]!;
      grad[0]! += err;
      for (let j = 0; j < d; j++) grad[j + 1]! += err * z[i]![j]!;
    }
    for (let j = 0; j <= d; j++) {
      grad[j]! = grad[j]! / n + (j === 0 ? 0 : (1.0 * w[j]!) / n);
      w[j]! -= lr * grad[j]!;
    }
  }
  return { means, scales, weights: w };
}

export function fitOdds(
  protocols: SnapshotProtocol[],
  asOf: string,
  terms: OddsTerm[],
  placebo?: Map<string, number>,
): OddsModel {
  const ages = protocols
    .map((p) => ageDays(asOf, p.listed_at))
    .filter((a): a is number => a !== null)
    .map((a) => a / 365)
    .sort((a, b) => a - b);
  const medianAgeYears = ages.length > 0 ? ages[Math.floor(ages.length / 2)]! : 1;
  const ctx = oddsContext(protocols);
  const feats = protocols.map((p) => oddsFeatures(p, asOf, medianAgeYears, ctx, terms, placebo, true));
  const target = protocols.map((p) => (isPreToken(p) ? 0 : 1));
  const { means, scales, weights } = fitLogit(feats, target);
  return { means, scales, weights, medianAgeYears, terms: [...terms], context: ctx };
}

export function tokenOdds(p: SnapshotProtocol, asOf: string, model: OddsModel): number {
  const f = oddsFeatures(p, asOf, model.medianAgeYears, model.context, model.terms);
  let z = model.weights[0]!;
  for (let j = 0; j < f.length; j++) {
    z += model.weights[j + 1]! * ((f[j]! - model.means[j]!) / model.scales[j]!);
  }
  return sigmoid(z);
}

/**
 * Each term's pull on one protocol's log-odds, in the model's term order: weight
 * times the protocol's standardised feature. The detail view shows these so a
 * reader can see which peer facts push the odds up and which pull them down.
 */
export function oddsContributions(
  p: SnapshotProtocol,
  asOf: string,
  model: OddsModel,
): { term: OddsTerm; pull: number }[] {
  const f = oddsFeatures(p, asOf, model.medianAgeYears, model.context, model.terms);
  return model.terms.map((term, j) => ({
    term,
    pull: model.weights[j + 1]! * ((f[j]! - model.means[j]!) / model.scales[j]!),
  }));
}

/** Area under the ROC curve, Mann-Whitney form. */
export function auc(scores: number[], labels: number[]): number {
  const pos = scores.filter((_, i) => labels[i] === 1);
  const neg = scores.filter((_, i) => labels[i] === 0);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const p of pos) {
    for (const n of neg) {
      if (p > n) wins += 1;
      else if (p === n) wins += 0.5;
    }
  }
  return wins / (pos.length * neg.length);
}

/** Brier score: mean squared error of the predicted probability. */
export function brier(scores: number[], labels: number[]): number {
  return scores.reduce((t, s, i) => t + (s - labels[i]!) ** 2, 0) / scores.length;
}

// ---------------------------------------------------------------------------
// Farm economics: pro-rata drop share, priced gas, a separate T-bill hurdle.
// ---------------------------------------------------------------------------

/** Typical fee per transaction on a chain, in dollars — the farm's gas table. */
export const CHAIN_FEES: Record<string, number> = {
  Solana: 0.25,
  Base: 0.5,
  Arbitrum: 0.5,
  Optimism: 0.5,
  Polygon: 0.5,
  Ethereum: 3,
  Bitcoin: 1,
};
export const DEFAULT_CHAIN_FEE = 0.5;
/** Transactions in a plan: two to set up, one a month to stay active, one to exit. */
export function planTxns(weeks: number): number {
  return 2 + Math.ceil(weeks / 4) + 1;
}

export function cheapestFee(p: SnapshotProtocol): number {
  let best = Infinity;
  for (const c of p.chains) {
    const f = CHAIN_FEES[c] ?? DEFAULT_CHAIN_FEE;
    if (f < best) best = f;
  }
  return best === Infinity ? DEFAULT_CHAIN_FEE : best;
}

export function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

export interface FarmEconomics {
  ticketUsd: number;
  dropShare: number;
  weeks: number;
  grossUsd: number;
  feesUsd: number;
  carryUsd: number;
  netUsd: number;
  hours: number;
  netPerHour: number;
  verdict: 'Farm' | 'Marginal' | 'Skip';
}

/**
 * One row's farm economics. The farmer's expected drop is their pro-rata share
 * of the drop pool — (ticket / TVL) of dropShare of the expected launch value.
 * Gas is priced, the T-bill carry is priced, and the verdict needs both: FARM
 * clears the carry and $25 an hour; MARGINAL nets positive after fees; SKIP
 * never covers its fees.
 */
export function farmEconomics(
  evUsd: number,
  p: SnapshotProtocol,
  ticketUsd: number,
  dropShare: number,
  weeks: number,
): FarmEconomics {
  const grossUsd = evUsd * dropShare * (ticketUsd / Math.max(1, p.tvl_usd));
  const feesUsd = planTxns(weeks) * cheapestFee(p);
  const carryUsd = ticketUsd * 0.04 * (weeks / 52);
  const netUsd = grossUsd - feesUsd;
  const hours = 0.75 + 0.17 * weeks;
  const netPerHour = netUsd / hours;
  const verdict: FarmEconomics['verdict'] =
    netPerHour >= 25 && grossUsd >= carryUsd
      ? 'Farm'
      : netUsd > 0
        ? 'Marginal'
        : 'Skip';
  return { ticketUsd, dropShare, weeks, grossUsd, feesUsd, carryUsd, netUsd, hours, netPerHour, verdict };
}

// ---------------------------------------------------------------------------
// Farm plans: six steps, each an action with what it costs and how long it takes.
// ---------------------------------------------------------------------------

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open so it counts in the protocol's own snapshots.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm'))
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge'))
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction'))
    return `Fund $${capital} and place one market position on ${name}, then leave it to settle.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa'))
    return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy open.`;
  if (c.includes('chain'))
    return `Bridge $${capital} of USDC to ${name} and use one of its own apps so the address is active on the chain.`;
  if (c.includes('payments'))
    return `Move $${capital} through ${name} on ${chain} and keep a small balance in its app.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * One protocol's farm plan: six steps, each an action with what it costs and how
 * long it takes, derived from the protocol's own record (category, chains, TVL,
 * age) and the priced gas on its cheapest chain. Never a slogan, never a
 * hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, ticketUsd: number): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const fee = cheapestFee(p);
  const gas = fee * 2;
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: `about $${gas.toFixed(2)} of gas for the first transactions on ${chain}`,
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${fee.toFixed(2)} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each month, such as a deposit, a borrow, a swap or a vote, on the ${ticketUsd >= 5000 ? '$' + ticketUsd + ' ticket' : 'same ticket'}.`,
      cost: `about $${fee.toFixed(2)} of gas a month`,
      time: '10 minutes a month',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** One step as a single string: action, then cost and time, within the gate's 20–600 chars. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

// ---------------------------------------------------------------------------
// The board
// ---------------------------------------------------------------------------

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  set: 'watchlist' | 'early' | 'off-list';
  age_days: number | null;
  implied_value_usd: number;
  fitted_value_usd: number;
  token_odds: number;
  value_p10: number;
  value_p25: number;
  value_p75: number;
  value_p90: number;
  rank_low: number;
  rank_high: number;
  model: {
    curve_intercept: number;
    curve_slope: number;
    chain_coef: number;
    log_tvl: number;
    log_chains: number;
    chain_adj_dex: number;
    age_days: number | null;
  };
  odds_terms: { term: string; pull: number }[];
  farm_steps: string[];
  farm_capital_usd: number;
  farm_hours: number;
  farm_gross_usd: number;
  farm_fees_usd: number;
  farm_carry_usd: number;
  farm_net_usd: number;
  farm_net_per_hour: number;
  verdict: string;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface LadderRow {
  label: string;
  terms: string[];
  test_a: number;
  test_b: number;
  kept: boolean;
  note: string;
}

export interface Validation {
  heldout_peers: number;
  curve_median_miss: number;
  curve_wf_miss: number;
  flat_median_miss: number;
  flat_wf_miss: number;
  odds_auc: number;
  odds_brier: number;
  odds_wf_auc: number;
  odds_wf_brier: number;
  odds_hash_auc: number;
  odds_hash_brier: number;
  odds_base_brier: number;
  odds_base_wf_brier: number;
  range_loo_p50: number;
  range_loo_p80: number;
  range_wf_p50: number;
  range_wf_p80: number;
  value_ladder: LadderRow[];
  odds_ladder: LadderRow[];
  value_kept: number;
  value_tried: number;
  odds_kept: number;
  odds_tried: number;
}

export interface Ledger {
  protocols_total: number;
  watchlist: number;
  ranked: number;
  ranked_watchlist: number;
  ranked_early: number;
  ranked_off_list: number;
  priced_comps: number;
  recorded_no_comp: number;
  live_set_aside: number;
  excluded_versioned: number;
  excluded_wrapped_or_staked: number;
  excluded_bridge_or_cex: number;
  excluded_other: number;
}

export interface PeerPoint {
  slug: string;
  tvl_usd: number;
  mcap_usd: number;
  chains: string[];
}

export interface CompactProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  off_list_size: number;
  live_size: number;
  farm_ticket_usd: number;
  farm_drop_share: number;
  farm_weeks: number;
  farm_counts: { farm: number; marginal: number; skip: number };
  curve: { intercept: number; slope: number; chain_coef: number; resid_sd: number; n: number; terms: string[] };
  odds: { median_age_years: number; terms: string[] };
  validation: Validation;
  ledger: Ledger;
  rows: BoardRow[];
  live: LiveRow[];
  peers: PeerPoint[];
  protocols: CompactProtocol[];
  checksum: string;
  implied_total_usd: number;
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[i]!;
}

/** A short checksum of the board, so the dashboard can prove it recomputed the same rows. */
export function boardChecksum(rows: { rank: number; slug: string; implied_value_usd: number }[]): string {
  let h = 2166136261;
  const s = rows.map((r) => `${r.rank}:${r.slug}:${r.implied_value_usd}`).join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// --- value validation: leave-one-out + expanding walk-forward over listing dates ---
function valueTests(
  peers: SnapshotProtocol[],
  asOf: string,
  terms: CurveTerm[],
  placebo: Map<string, number>,
): { loo: number; wf: number } {
  const looA: number[] = [];
  const looP: number[] = [];
  for (let i = 0; i < peers.length; i++) {
    const train = peers.filter((_, j) => j !== i);
    const m = fitCurve(train, asOf, terms, placebo);
    const p = peers[i]!;
    const pred = Math.pow(
      10,
      curveDesign(p, asOf, terms, m.catAdj, m.medLnAge, placebo).reduce(
        (t, v, j) => t + v * m.beta[j]!,
        0,
      ),
    );
    looA.push(p.mcap_usd!);
    looP.push(pred);
  }
  const dated = peers
    .filter((p) => p.listed_at)
    .sort((a, b) => Date.parse(a.listed_at!) - Date.parse(b.listed_at!));
  const undated = peers.filter((p) => !p.listed_at);
  const wfA: number[] = [];
  const wfP: number[] = [];
  for (let i = 30; i < dated.length; i++) {
    const train = [...undated, ...dated.slice(0, i)];
    const m = fitCurve(train, asOf, terms, placebo);
    const p = dated[i]!;
    const pred = Math.pow(
      10,
      curveDesign(p, asOf, terms, m.catAdj, m.medLnAge, placebo).reduce(
        (t, v, j) => t + v * m.beta[j]!,
        0,
      ),
    );
    wfA.push(p.mcap_usd!);
    wfP.push(pred);
  }
  return { loo: medianMiss(looA, looP), wf: medianMiss(wfA, wfP) };
}

// --- odds validation: ten-fold CV + walk-forward over listing dates + hash split ---
function oddsTests(
  protocols: SnapshotProtocol[],
  asOf: string,
  terms: OddsTerm[],
  placebo?: Map<string, number>,
): { cvAuc: number; cvBrier: number; wfAuc: number; wfBrier: number; hashAuc: number; hashBrier: number } {
  const ages = protocols
    .map((p) => ageDays(asOf, p.listed_at))
    .filter((a): a is number => a !== null)
    .map((a) => a / 365)
    .sort((a, b) => a - b);
  const medianAgeYears = ages.length > 0 ? ages[Math.floor(ages.length / 2)]! : 1;
  const fitOn = (train: SnapshotProtocol[]) => {
    const ctx = oddsContext(train);
    const feats = train.map((p) => oddsFeatures(p, asOf, medianAgeYears, ctx, terms, placebo, true));
    const target = train.map((p) => (isPreToken(p) ? 0 : 1));
    return { ctx, fit: fitLogit(feats, target) };
  };
  const scoreWith = (
    m: { ctx: OddsContext; fit: { means: number[]; scales: number[]; weights: number[] } },
    test: SnapshotProtocol[],
  ): number[] =>
    test.map((p) => {
      const f = oddsFeatures(p, asOf, medianAgeYears, m.ctx, terms, placebo);
      let z = m.fit.weights[0]!;
      for (let j = 0; j < f.length; j++) {
        z += m.fit.weights[j + 1]! * ((f[j]! - m.fit.means[j]!) / m.fit.scales[j]!);
      }
      return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
    });
  // Ten-fold cross-validation, folds by slug hash.
  const cvScores: number[] = [];
  const cvLabels: number[] = [];
  for (let k = 0; k < 10; k++) {
    const test = protocols.filter((p) => hash32(p.slug) % 10 === k);
    const train = protocols.filter((p) => hash32(p.slug) % 10 !== k);
    const m = fitOn(train);
    cvScores.push(...scoreWith(m, test));
    cvLabels.push(...test.map((p) => (isPreToken(p) ? 0 : 1)));
  }
  // Walk-forward: fit on the older 80% of dated protocols plus the undated ones,
  // test on the newest 20% of dated protocols.
  const dated = protocols
    .filter((p) => p.listed_at)
    .sort((a, b) => Date.parse(a.listed_at!) - Date.parse(b.listed_at!));
  const cut = dated[Math.floor(dated.length * 0.8)]!;
  const wfTrain = [
    ...protocols.filter((p) => !p.listed_at),
    ...dated.filter((p) => Date.parse(p.listed_at!) < Date.parse(cut.listed_at!)),
  ];
  const wfTest = dated.filter((p) => Date.parse(p.listed_at!) >= Date.parse(cut.listed_at!));
  const wfModel = fitOn(wfTrain);
  const wfScores = scoreWith(wfModel, wfTest);
  const wfLabels = wfTest.map((p) => (isPreToken(p) ? 0 : 1));
  // Hash split: fit on odd hashes, test on even.
  const odd = protocols.filter((p) => hash32(p.slug) % 2 === 1);
  const even = protocols.filter((p) => hash32(p.slug) % 2 === 0);
  const hashModel = fitOn(odd);
  const hashScores = scoreWith(hashModel, even);
  const hashLabels = even.map((p) => (isPreToken(p) ? 0 : 1));
  return {
    cvAuc: auc(cvScores, cvLabels),
    cvBrier: brier(cvScores, cvLabels),
    wfAuc: auc(wfScores, wfLabels),
    wfBrier: brier(wfScores, wfLabels),
    hashAuc: auc(hashScores, hashLabels),
    hashBrier: brier(hashScores, hashLabels),
  };
}

// --- range honesty: do the printed P25–P75 / P10–P90 bands hold what they claim? ---
function rangeHonesty(
  peers: SnapshotProtocol[],
  asOf: string,
  draws: number,
  terms: CurveTerm[],
): { loo50: number; loo80: number; wf50: number; wf80: number } {
  const rng = mulberry32(20261207);
  const band = (
    train: SnapshotProtocol[],
    target: SnapshotProtocol,
  ): { p25: number; p75: number; p10: number; p90: number } => {
    const vals: number[] = [];
    for (let b = 0; b < draws; b++) {
      const sample: SnapshotProtocol[] = [];
      for (let i = 0; i < train.length; i++) sample.push(train[Math.floor(rng() * train.length)]!);
      const m = fitCurve(sample, asOf, terms, new Map());
      // A predictive band, not a confidence band: the curve's refit plus one
      // residual drawn from that refit's own peers, so the band carries the
      // spread a real token's value actually shows around the curve.
      const res = curveResiduals(sample, m, asOf, terms);
      const logFit = curveDesign(target, asOf, terms, m.catAdj, m.medLnAge, new Map()).reduce(
        (t, v, j) => t + v * m.beta[j]!,
        0,
      );
      vals.push(Math.pow(10, logFit + res[Math.floor(rng() * res.length)]!));
    }
    vals.sort((a, b) => a - b);
    return {
      p25: percentile(vals, 0.25),
      p75: percentile(vals, 0.75),
      p10: percentile(vals, 0.1),
      p90: percentile(vals, 0.9),
    };
  };
  let loo50 = 0;
  let loo80 = 0;
  for (let i = 0; i < peers.length; i++) {
    const train = peers.filter((_, j) => j !== i);
    const p = peers[i]!;
    const bd = band(train, p);
    if (p.mcap_usd! >= bd.p25 && p.mcap_usd! <= bd.p75) loo50++;
    if (p.mcap_usd! >= bd.p10 && p.mcap_usd! <= bd.p90) loo80++;
  }
  const dated = peers
    .filter((p) => p.listed_at)
    .sort((a, b) => Date.parse(a.listed_at!) - Date.parse(b.listed_at!));
  const undated = peers.filter((p) => !p.listed_at);
  // Walk-forward, the same expanding window as the miss: each dated peer after
  // the first thirty is banded from every peer listed before it.
  let wf50 = 0;
  let wf80 = 0;
  let wfN = 0;
  for (let i = 30; i < dated.length; i++) {
    const train = [...undated, ...dated.slice(0, i)];
    const p = dated[i]!;
    const bd = band(train, p);
    if (p.mcap_usd! >= bd.p25 && p.mcap_usd! <= bd.p75) wf50++;
    if (p.mcap_usd! >= bd.p10 && p.mcap_usd! <= bd.p90) wf80++;
    wfN++;
  }
  return {
    loo50: loo50 / peers.length,
    loo80: loo80 / peers.length,
    wf50: wfN > 0 ? wf50 / wfN : 0,
    wf80: wfN > 0 ? wf80 / wfN : 0,
  };
}

/** The board: every rankable pre-token protocol, ranked by expected launch value. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlistSet = new Set(snapshot.watchlist);
  const comps = pricedComps(snapshot);
  const placebo = placeboGrowth(comps);

  // --- value ladder: greedy forward selection, both held-out tests must improve ---
  const valueCandidates: { label: string; term: CurveTerm }[] = [
    { label: '+ Category (shrunk)', term: 'cat' },
    { label: '+ 7-day growth', term: 'growth' },
    { label: '+ No-token age', term: 'lnAge' },
    { label: '+ Chain count', term: 'logCh' },
    { label: '+ Size bend', term: 'bend' },
  ];
  const valueLadder: LadderRow[] = [];
  let valueTerms: CurveTerm[] = [];
  let curValue = valueTests(comps, snapshot.as_of, [], placebo);
  valueLadder.push({
    label: 'Size curve',
    terms: [],
    test_a: round4(curValue.loo),
    test_b: round4(curValue.wf),
    kept: true,
    note: 'baseline',
  });
  for (const c of valueCandidates) {
    const trial = valueTests(comps, snapshot.as_of, [...valueTerms, c.term], placebo);
    const kept = trial.loo < curValue.loo && trial.wf < curValue.wf;
    valueLadder.push({
      label: c.label,
      terms: [...valueTerms, c.term],
      test_a: round4(trial.loo),
      test_b: round4(trial.wf),
      kept,
      note: kept ? 'kept — both tests improve' : 'tested, not kept',
    });
    if (kept) {
      valueTerms = [...valueTerms, c.term];
      curValue = trial;
    }
  }
  const placeboValue = valueTests(comps, snapshot.as_of, [...valueTerms, 'placebo'], placebo);
  valueLadder.push({
    label: '+ Placebo: other\u2019s growth',
    terms: [...valueTerms, 'placebo'],
    test_a: round4(placeboValue.loo),
    test_b: round4(placeboValue.wf),
    kept: false,
    note:
      placeboValue.loo < curValue.loo && placeboValue.wf < curValue.wf
        ? 'WARNING — noise helped; the tests are not separating signal'
        : 'rejected — must not help',
  });
  const curve = fitSizeCurve(comps, snapshot.as_of, valueTerms);
  const flatLoo = medianMiss(
    comps.map((p) => p.mcap_usd!),
    comps.map((p) => p.tvl_usd * 0.25),
  );
  const flatWf = (() => {
    const dated = comps
      .filter((p) => p.listed_at)
      .sort((a, b) => Date.parse(a.listed_at!) - Date.parse(b.listed_at!));
    const cut = dated[Math.floor(dated.length * 0.8)]!;
    const test = dated.filter((p) => Date.parse(p.listed_at!) >= Date.parse(cut.listed_at!));
    return medianMiss(
      test.map((p) => p.mcap_usd!),
      test.map((p) => p.tvl_usd * 0.25),
    );
  })();

  // --- odds ladder: greedy forward selection, both held-out Briers must improve ---
  const oddsPlacebo = (() => {
    const ordered = [...snapshot.protocols].sort((a, b) => (a.slug < b.slug ? -1 : 1));
    const pg = new Map<string, number>();
    ordered.forEach((p, i) => {
      const q = ordered[(i + 1) % ordered.length]!;
      pg.set(p.slug, q.change_7d === null ? 0 : Math.min(30, Math.max(-30, q.change_7d)) / 100);
    });
    return pg;
  })();
  const oddsLadder: LadderRow[] = [];
  let oddsTerms: OddsTerm[] = [];
  const peers = oddsPeers(snapshot);
  let curOdds = oddsTests(peers, snapshot.as_of, [], oddsPlacebo);
  oddsLadder.push({
    label: 'Base rate',
    terms: [],
    test_a: round4(curOdds.cvBrier),
    test_b: round4(curOdds.wfBrier),
    kept: true,
    note: 'baseline',
  });
  for (const term of ODDS_CANDIDATES) {
    if (term === 'placebo') continue;
    const trial = oddsTests(peers, snapshot.as_of, [...oddsTerms, term], oddsPlacebo);
    const kept = trial.cvBrier < curOdds.cvBrier && trial.wfBrier < curOdds.wfBrier;
    oddsLadder.push({
      label: `+ ${term}`,
      terms: [...oddsTerms, term],
      test_a: round4(trial.cvBrier),
      test_b: round4(trial.wfBrier),
      kept,
      note: kept ? 'kept — both tests improve' : 'tested, not kept',
    });
    if (kept) {
      oddsTerms = [...oddsTerms, term];
      curOdds = trial;
    }
  }
  const placeboOdds = oddsTests(
    peers,
    snapshot.as_of,
    [...oddsTerms, 'placebo'],
    oddsPlacebo,
  );
  oddsLadder.push({
    label: '+ Placebo: other\u2019s growth',
    terms: [...oddsTerms, 'placebo'],
    test_a: round4(placeboOdds.cvBrier),
    test_b: round4(placeboOdds.wfBrier),
    kept: false,
    note:
      placeboOdds.cvBrier < curOdds.cvBrier && placeboOdds.wfBrier < curOdds.wfBrier
        ? 'WARNING — noise helped; the tests are not separating signal'
        : 'rejected — must not help',
  });
  const odds = fitOdds(peers, snapshot.as_of, oddsTerms, oddsPlacebo);
  const fullOdds = oddsTests(peers, snapshot.as_of, oddsTerms, oddsPlacebo);
  const baseRate = peers.filter((p) => !isPreToken(p)).length / peers.length;
  const baseBrier = baseRate * (1 - baseRate) ** 2 + (1 - baseRate) * baseRate ** 2;
  const wfBaseBrier = (() => {
    const dated = peers
      .filter((p) => p.listed_at)
      .sort((a, b) => Date.parse(a.listed_at!) - Date.parse(b.listed_at!));
    const cut = dated[Math.floor(dated.length * 0.8)]!;
    const test = dated.filter((p) => Date.parse(p.listed_at!) >= Date.parse(cut.listed_at!));
    const r = test.filter((p) => !isPreToken(p)).length / test.length;
    return r * (1 - r) ** 2 + (1 - r) * r ** 2;
  })();

  // --- range honesty, 50 bootstrap draws per band ---
  const honesty = rangeHonesty(comps, snapshot.as_of, 50, valueTerms);

  const validation: Validation = {
    heldout_peers: comps.length,
    curve_median_miss: round4(curValue.loo),
    curve_wf_miss: round4(curValue.wf),
    flat_median_miss: round4(flatLoo),
    flat_wf_miss: round4(flatWf),
    odds_auc: round4(fullOdds.cvAuc),
    odds_brier: round4(fullOdds.cvBrier),
    odds_wf_auc: round4(fullOdds.wfAuc),
    odds_wf_brier: round4(fullOdds.wfBrier),
    odds_hash_auc: round4(fullOdds.hashAuc),
    odds_hash_brier: round4(fullOdds.hashBrier),
    odds_base_brier: round4(baseBrier),
    odds_base_wf_brier: round4(wfBaseBrier),
    range_loo_p50: round4(honesty.loo50),
    range_loo_p80: round4(honesty.loo80),
    range_wf_p50: round4(honesty.wf50),
    range_wf_p80: round4(honesty.wf80),
    value_ladder: valueLadder,
    odds_ladder: oddsLadder,
    value_kept: valueTerms.length,
    value_tried: valueCandidates.length,
    odds_kept: oddsTerms.length,
    odds_tried: ODDS_CANDIDATES.length - 1,
  };

  // --- the ranked set: the watchlist, then every other rankable pre-token protocol ---
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const ranked = [...chosen.values()];

  // --- bootstrap: rank ranges and implied-value bands, 200 seeded resamples ---
  const rng = mulberry32(20261207);
  const B = 200;
  const rankLists: number[][] = ranked.map(() => []);
  const valueLists: number[][] = ranked.map(() => []);
  for (let b = 0; b < B; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(rng() * comps.length)]!);
    const c = fitSizeCurve(sample, snapshot.as_of, valueTerms);
    // The rank range comes from the curve's own uncertainty; the value band
    // adds one residual drawn from this refit's peers, so it is predictive.
    const res = curveResiduals(sample, c, snapshot.as_of, valueTerms);
    const scored = ranked
      .map((p) => {
        const fit = fittedValue(p, c, snapshot.as_of);
        const val = Math.pow(10, Math.log10(fit) + res[Math.floor(rng() * res.length)]!);
        return {
          slug: p.slug,
          ev: Math.max(1, Math.round(fit * tokenOdds(p, snapshot.as_of, odds))),
          fit,
          val,
        };
      })
      .sort((x, y) => y.ev - x.ev || (x.slug < y.slug ? -1 : 1));
    scored.forEach((s, i) => {
      const idx = ranked.findIndex((p) => p.slug === s.slug);
      rankLists[idx]!.push(i + 1);
      valueLists[idx]!.push(Math.max(1, Math.round(s.val * tokenOdds(ranked[idx]!, snapshot.as_of, odds))));
    });
  }

  // --- farm economics at the default ticket: $5,000, 7.5% drop, 12 weeks ---
  const TICKET = 5000;
  const DROP = 0.075;
  const WEEKS = 12;
  const scored = ranked.map((p) => {
    const fit = fittedValue(p, curve, snapshot.as_of);
    const o = tokenOdds(p, snapshot.as_of, odds);
    const ev = Math.max(1, Math.round(fit * o));
    const age = ageDays(snapshot.as_of, p.listed_at);
    return { p, fit, odds: o, ev, age };
  });
  scored.sort((a, b) => b.ev - a.ev || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  let farmCount = 0;
  let marginalCount = 0;
  let skipCount = 0;
  const board: BoardRow[] = scored.map((s, i) => {
    const idx = ranked.findIndex((p) => p.slug === s.p.slug);
    const rs = [...rankLists[idx]!].sort((a, b) => a - b);
    const vs = [...valueLists[idx]!].sort((a, b) => a - b);
    const steps = farmSteps(s.p, s.age, TICKET);
    const capital = capitalFor(s.p);
    const hold = holdDaysFor(s.age);
    const hours = 0.75 + 0.17 * WEEKS;
    const econ = farmEconomics(s.ev, s.p, TICKET, DROP, WEEKS);
    if (econ.verdict === 'Farm') farmCount++;
    else if (econ.verdict === 'Marginal') marginalCount++;
    else skipCount++;
    const logTvl = Math.log10(Math.max(1, s.p.tvl_usd));
    const logChains = Math.log10(s.p.chains.length + 1);
    const chainAt = curve.terms.indexOf('logCh');
    const chainCoef = chainAt < 0 ? 0 : curve.beta[2 + chainAt]!;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      on_watchlist: watchlistSet.has(s.p.slug),
      set: watchlistSet.has(s.p.slug)
        ? 'watchlist'
        : s.p.tvl_usd >= snapshot.floor_usd
          ? 'off-list'
          : 'early',
      age_days: s.age,
      implied_value_usd: s.ev,
      fitted_value_usd: Math.max(1, Math.round(s.fit)),
      token_odds: round4(s.odds),
      value_p10: percentile(vs, 0.1),
      value_p25: percentile(vs, 0.25),
      value_p75: percentile(vs, 0.75),
      value_p90: percentile(vs, 0.9),
      rank_low: percentile(rs, 0.1),
      rank_high: percentile(rs, 0.9),
      model: {
        curve_intercept: round4(curve.beta[0]!),
        curve_slope: round4(curve.beta[1]!),
        chain_coef: round4(chainCoef),
        log_tvl: round4(logTvl),
        log_chains: round4(logChains),
        chain_adj_dex: round4(chainCoef * logChains),
        age_days: s.age,
      },
      odds_terms: oddsContributions(s.p, snapshot.as_of, odds).map((c) => ({
        term: c.term,
        pull: round4(c.pull),
      })),
      farm_steps: steps.map(stepText),
      farm_capital_usd: capital,
      farm_hours: round4(hours),
      farm_gross_usd: Math.round(econ.grossUsd * 100) / 100,
      farm_fees_usd: Math.round(econ.feesUsd * 100) / 100,
      farm_carry_usd: Math.round(econ.carryUsd * 100) / 100,
      farm_net_usd: Math.round(econ.netUsd * 100) / 100,
      farm_net_per_hour: Math.round(econ.netPerHour * 100) / 100,
      verdict: econ.verdict === 'Farm' ? 'Farm' : econ.verdict === 'Marginal' ? 'Marginal' : 'Skip',
    };
  });

  // --- the live set, set aside: protocols that already record a token, by market cap ---
  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));

  // --- the ledger: every one of the 758 protocols accounted for, in exactly one group ---
  const excluded = snapshot.protocols.filter((p) => isPreToken(p) && !chosen.has(p.slug));
  const liveCount = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const ledger: Ledger = {
    protocols_total: snapshot.protocols.length,
    watchlist: snapshot.watchlist.length,
    ranked: board.length,
    ranked_watchlist: board.filter((r) => r.set === 'watchlist').length,
    ranked_early: board.filter((r) => r.set === 'early').length,
    ranked_off_list: board.filter((r) => r.set === 'off-list').length,
    priced_comps: comps.length,
    recorded_no_comp: liveCount - comps.length,
    live_set_aside: liveCount,
    excluded_versioned: excluded.filter((p) => VERSIONED.test(p.name)).length,
    excluded_wrapped_or_staked: excluded.filter(
      (p) => !VERSIONED.test(p.name) && (WRAPPED_WORD.test(p.name) || EXCHANGE_NAME.test(p.name)),
    ).length,
    excluded_bridge_or_cex: excluded.filter(
      (p) =>
        !VERSIONED.test(p.name) &&
        !WRAPPED_WORD.test(p.name) &&
        !EXCHANGE_NAME.test(p.name) &&
        EXCLUDED_CATEGORIES.has(p.category ?? ''),
    ).length,
    excluded_other: 0,
  };
  ledger.excluded_other =
    excluded.length -
    ledger.excluded_versioned -
    ledger.excluded_wrapped_or_staked -
    ledger.excluded_bridge_or_cex;

  const chainAtAll = curve.terms.indexOf('logCh');
  const chainCoefAll = chainAtAll < 0 ? 0 : curve.beta[2 + chainAtAll]!;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: ledger.ranked_early,
    off_list_size: ledger.ranked_off_list,
    live_size: live.length,
    farm_ticket_usd: TICKET,
    farm_drop_share: DROP,
    farm_weeks: WEEKS,
    farm_counts: { farm: farmCount, marginal: marginalCount, skip: skipCount },
    curve: {
      intercept: round4(curve.beta[0]!),
      slope: round4(curve.beta[1]!),
      chain_coef: round4(chainCoefAll),
      resid_sd: round4(curve.residSd),
      n: curve.n,
      terms: [...curve.terms],
    },
    odds: { median_age_years: round4(odds.medianAgeYears), terms: [...oddsTerms] },
    validation,
    ledger,
    rows: board,
    live,
    peers: comps.map((p) => ({
      slug: p.slug,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      chains: p.chains,
    })),
    protocols: snapshot.protocols.map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
    })),
    checksum: boardChecksum(board),
    implied_total_usd: board.reduce((t, r) => t + r.implied_value_usd, 0),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('snapshot.json is not JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new Error('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new Error('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new Error('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new Error('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new Error('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new Error(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (
      typeof p.slug !== 'string' ||
      typeof p.name !== 'string' ||
      typeof p.tvl_usd !== 'number' ||
      !Number.isFinite(p.tvl_usd)
    ) {
      throw new Error(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains)
        ? p.chains.filter((c): c is string => typeof c === 'string')
        : [],
      tvl_usd: p.tvl_usd,
      change_7d:
        typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd:
        typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) {
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
  }
  if (
    board.length >= 2 &&
    board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd
  ) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${r.farm_steps.length} farm steps`;
    }
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

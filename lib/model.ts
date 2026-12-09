// Token Radar — radar-2 model (written fresh for token-radar-01, 2026-12-07).
//
// The board ranks the pre-token protocols the snapshot can see, by the expected value of
// their launch: a fitted token value times the peers' odds that a protocol like this one
// records a token at all. Every number below is fitted from the snapshot's own figures;
// no protocol name is ever special-cased.
//
//   value curve  log10(market cap) = a + b * log10(TVL), Huber-robust, fitted on the
//                live-token peers (the protocols that already record a token with a market
//                cap). A category's median residual, shrunk by its peer count, adjusts it.
//                A damped 7-day growth factor rewards momentum without letting one
//                4,448% week (shift-defi) run the board.
//   peer odds    P(records a token | log TVL, age, chain count, category token rate,
//                7-day growth), a logistic fit on all 758 protocols. Age is the strong
//                record a token, 80% of those over four years do. The odds are the peers'
//                cross-sectional record, not a promise that a token is coming.
//   expected     implied_value_usd = fitted_value_usd * odds, rounded to whole dollars.
//                The board ranks by this expected value; the fitted value and the odds are
//                shown beside it so a reader can see which half of the number is doing the work.
//   validation   The peers are split in two by a hash of the slug (deterministic). The curve
//                and the odds are fitted on one half and tested on the other; the dashboard
//                reports the held-out miss against the starter's flat 0.25x TVL multiple.
//   rank ranges  200 bootstrap resamples of the live peers (seeded, deterministic) refit
//                the curve; each row reports its rank's 10th–90th percentile range.
//
// The snapshot carries no ranking, no implied value and no farm plan. Deriving them is
// this file's work. A protocol "records no token" in the snapshot is never written as
// "has no token": DefiLlama's record is not proof.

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

export const MODEL_VERSION = 'radar-2';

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

/** A stable 32-bit hash of a string, for the deterministic held-out split. */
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

/** The live-token peers the value curve is fitted on: a token with a market cap and a TVL. */
export function livePeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
}

export interface SizeCurve {
  intercept: number;
  slope: number;
  /** Median residual per category, shrunk toward 0 by peer count. */
  categoryAdj: Record<string, number>;
  /** Residual spread in dex (log10), for the dashboard's honesty line. */
  residSd: number;
  n: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

function ols(xs: number[], ys: number[]): { a: number; b: number } {
  const n = xs.length;
  const mx = xs.reduce((t, v) => t + v, 0) / n;
  const my = ys.reduce((t, v) => t + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) * (xs[i]! - mx);
  }
  const b = sxx === 0 ? 0 : sxy / sxx;
  return { a: my - b * mx, b };
}

/**
 * Huber-robust log-log fit of market cap on TVL: ordinary least squares, then three
 * reweighting rounds that down-weight residuals past 1.345 robust sigmas. Deterministic.
 */
export function fitSizeCurve(peers: SnapshotProtocol[]): SizeCurve {
  const xs = peers.map((p) => Math.log10(p.tvl_usd));
  const ys = peers.map((p) => Math.log10(p.mcap_usd!));
  let { a, b } = ols(xs, ys);
  for (let round = 0; round < 3; round++) {
    const res = xs.map((x, i) => ys[i]! - (a + b * x));
    const sigma = 1.4826 * median(res.map((r) => Math.abs(r - median(res))));
    if (sigma <= 0) break;
    const k = 1.345 * sigma;
    let sw = 0;
    let swx = 0;
    let swy = 0;
    let swxx = 0;
    let swxy = 0;
    for (let i = 0; i < xs.length; i++) {
      const w = Math.abs(res[i]!) <= k ? 1 : k / Math.abs(res[i]!);
      sw += w;
      swx += w * xs[i]!;
      swy += w * ys[i]!;
      swxx += w * xs[i]! * xs[i]!;
      swxy += w * xs[i]! * ys[i]!;
    }
    const denom = sw * swxx - swx * swx;
    if (denom === 0) break;
    const b2 = (sw * swxy - swx * swy) / denom;
    const a2 = (swy - b2 * swx) / sw;
    if (!Number.isFinite(a2) || !Number.isFinite(b2)) break;
    a = a2;
    b = b2;
  }
  const res = xs.map((x, i) => ys[i]! - (a + b * x));
  const residSd = Math.sqrt(res.reduce((t, r) => t + r * r, 0) / Math.max(1, res.length));
  // Category adjustments: median residual per category, shrunk by n/(n+5).
  const byCat = new Map<string, number[]>();
  peers.forEach((p, i) => {
    const c = p.category ?? 'Uncategorised';
    const arr = byCat.get(c) ?? [];
    arr.push(res[i]!);
    byCat.set(c, arr);
  });
  const categoryAdj: Record<string, number> = {};
  for (const [c, rs] of byCat) {
    if (rs.length >= 3) categoryAdj[c] = median(rs) * (rs.length / (rs.length + 5));
  }
  return { intercept: a, slope: b, categoryAdj, residSd, n: peers.length };
}

/** The fitted token value for one protocol under the curve, before odds. */
export function fittedValue(
  p: SnapshotProtocol,
  curve: SizeCurve,
): { fitted: number; growthMult: number; categoryAdj: number } {
  const logTvl = Math.log10(Math.max(1, p.tvl_usd));
  const catAdj = curve.categoryAdj[p.category ?? 'Uncategorised'] ?? 0;
  // Damped growth: a week's move helps, but a +4,448% week is worth no more than +200%.
  const g = p.change_7d === null ? 0 : Math.min(200, Math.max(-50, p.change_7d));
  const growthMult = Math.min(1.5, Math.max(0.9, 1 + 0.25 * (g / 100)));
  const logFit = curve.intercept + curve.slope * logTvl + catAdj;
  const fitted = Math.pow(10, logFit) * growthMult;
  return { fitted, growthMult, categoryAdj: catAdj };
}

// ---------------------------------------------------------------------------
// Peer odds: P(records a token | log TVL, age, chain count), logistic, fitted
// on all 758 protocols by plain gradient descent. Deterministic, no libraries.
// ---------------------------------------------------------------------------

export interface OddsModel {
  /** Feature means and scales, in order [log10 TVL, age in years, log10(chains+1), category token rate, clamped 7d growth]. */
  means: number[];
  scales: number[];
  /** Weights, intercept first. */
  weights: number[];
  /** Median age in years, used where listed_at is null. */
  medianAgeYears: number;
  /** Share of protocols in each category that record a token, shrunk toward the prior. */
  categoryRates: Record<string, number>;
  categoryPrior: number;
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

function oddsFeatures(
  p: SnapshotProtocol,
  asOf: string,
  medianAgeYears: number,
  categoryRates: Record<string, number>,
  categoryPrior: number,
): number[] {
  const age = ageDays(asOf, p.listed_at);
  const ageYears = age === null ? medianAgeYears : age / 365;
  const growth = p.change_7d === null ? 0 : Math.min(200, Math.max(-50, p.change_7d)) / 100;
  return [
    Math.log10(Math.max(1, p.tvl_usd)),
    ageYears,
    Math.log10(p.chains.length + 1),
    categoryRates[p.category ?? 'null'] ?? categoryPrior,
    growth,
  ];
}

export function fitOdds(
  protocols: SnapshotProtocol[],
  asOf: string,
): OddsModel {
  const ages = protocols
    .map((p) => ageDays(asOf, p.listed_at))
    .filter((a): a is number => a !== null)
    .map((a) => a / 365)
    .sort((a, b) => a - b);
  const medianAgeYears = ages.length > 0 ? ages[Math.floor(ages.length / 2)]! : 1;
  // Category token rates from this fit's own protocols only, shrunk toward the prior
  // 0.55 with 5 pseudo-counts, so a small category cannot swing the odds on its own.
  const categoryPrior = 0.55;
  const catStats = new Map<string, [number, number]>();
  for (const p of protocols) {
    const c = p.category ?? 'null';
    const s = catStats.get(c) ?? [0, 0];
    s[1] += 1;
    if (!isPreToken(p)) s[0] += 1;
    catStats.set(c, s);
  }
  const categoryRates: Record<string, number> = {};
  for (const [c, [withToken, n]] of catStats) {
    categoryRates[c] = (withToken + 5 * categoryPrior) / (n + 5);
  }
  const feats = protocols.map((p) =>
    oddsFeatures(p, asOf, medianAgeYears, categoryRates, categoryPrior),
  );
  const d = feats[0]!.length;
  const means = feats[0]!.map(
    (_, j) => feats.reduce((t, f) => t + f[j]!, 0) / feats.length,
  );
  const scales = feats[0]!.map((_, j) => {
    const m = means[j]!;
    const sd = Math.sqrt(feats.reduce((t, f) => t + (f[j]! - m) ** 2, 0) / feats.length);
    return sd > 0 ? sd : 1;
  });
  const target = protocols.map((p) => (isPreToken(p) ? 0 : 1));
  // Gradient descent, L2 1.0, 600 steps, fixed step. Deterministic.
  const w: number[] = new Array(d + 1).fill(0);
  const lr = 0.25;
  for (let step = 0; step < 600; step++) {
    const grad: number[] = new Array(d + 1).fill(0);
    for (let i = 0; i < feats.length; i++) {
      const f = feats[i]!;
      const z =
        w[0]! +
        f.reduce((t, v, j) => t + w[j + 1]! * ((v - means[j]!) / scales[j]!), 0);
      const err = sigmoid(z) - target[i]!;
      grad[0]! += err;
      for (let j = 0; j < d; j++) grad[j + 1]! += err * ((f[j]! - means[j]!) / scales[j]!);
    }
    for (let j = 0; j <= d; j++) {
      grad[j]! = grad[j]! / feats.length + (j === 0 ? 0 : (1.0 * w[j]!) / feats.length);
      w[j]! -= lr * grad[j]!;
    }
  }
  return { means, scales, weights: w, medianAgeYears, categoryRates, categoryPrior };
}

export function tokenOdds(p: SnapshotProtocol, asOf: string, model: OddsModel): number {
  const f = oddsFeatures(p, asOf, model.medianAgeYears, model.categoryRates, model.categoryPrior);
  const z =
    model.weights[0]! +
    f.reduce((t, v, j) => t + model.weights[j + 1]! * ((v - model.means[j]!) / model.scales[j]!), 0);
  return sigmoid(z);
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

/** Median absolute multiplicative miss: median(actual / predicted) folded to >= 1. */
export function medianMiss(actual: number[], predicted: number[]): number {
  const ratios = actual.map((a, i) => {
    const r = a / Math.max(1, predicted[i]!);
    return r >= 1 ? r : 1 / r;
  });
  return median(ratios);
}

// ---------------------------------------------------------------------------
// Farm plans
// ---------------------------------------------------------------------------

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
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
 * One protocol's farm plan: six steps, each an action with what it costs and how long
 * it takes, derived from the protocol's own record (category, chains, TVL, age).
 * Never a slogan, never a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const gas = capital >= 150 ? 8 : 4;
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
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
  age_days: number | null;
  implied_value_usd: number;
  fitted_value_usd: number;
  token_odds: number;
  rank_low: number;
  rank_high: number;
  model: {
    curve_intercept: number;
    curve_slope: number;
    growth_multiplier: number;
    category_adjustment: number;
    age_days: number | null;
  };
  farm_steps: string[];
  farm_capital_usd: number;
  farm_hours: number;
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

export interface Validation {
  heldout_peers: number;
  curve_median_miss: number;
  flat_median_miss: number;
  odds_auc: number;
  odds_brier: number;
}

export interface Ledger {
  protocols_total: number;
  watchlist: number;
  ranked: number;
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
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  curve: { intercept: number; slope: number; resid_sd: number; n: number };
  odds: { median_age_years: number };
  validation: Validation;
  ledger: Ledger;
  rows: BoardRow[];
  live: LiveRow[];
  peers: PeerPoint[];
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** The verdict a row earns from its expected value against the cost of farming it. */
function verdictFor(ev: number, hours: number): string {
  const perHour = ev / Math.max(1, hours);
  if (ev >= 50000 && perHour >= 500) return 'Worth farming';
  if (ev >= 10000) return 'Marginal — farm only if already active there';
  return 'Watch — low expected value';
}

/** Bootstrap rank ranges: 200 seeded resamples of the live peers refit the curve. */
function bootstrapRanges(
  ranked: SnapshotProtocol[],
  peers: SnapshotProtocol[],
  asOf: string,
  odds: OddsModel,
): Map<string, { low: number; high: number }> {
  const rng = mulberry32(20261207);
  const rankLists: number[][] = ranked.map(() => []);
  const B = 200;
  for (let b = 0; b < B; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < peers.length; i++) {
      sample.push(peers[Math.floor(rng() * peers.length)]!);
    }
    const curve = fitSizeCurve(sample);
    const scored = ranked
      .map((p) => {
        const { fitted } = fittedValue(p, curve);
        return { slug: p.slug, ev: Math.max(1, Math.round(fitted * tokenOdds(p, asOf, odds))) };
      })
      .sort((x, y) => y.ev - x.ev || (x.slug < y.slug ? -1 : 1));
    scored.forEach((s, i) => {
      const idx = ranked.findIndex((p) => p.slug === s.slug);
      rankLists[idx]!.push(i + 1);
    });
  }
  const out = new Map<string, { low: number; high: number }>();
  ranked.forEach((p, i) => {
    const rs = [...rankLists[i]!].sort((a, b) => a - b);
    out.set(p.slug, {
      low: rs[Math.floor(rs.length * 0.1)] ?? 1,
      high: rs[Math.floor(rs.length * 0.9)] ?? ranked.length,
    });
  });
  return out;
}

/** The board: every rankable pre-token protocol, ranked by expected launch value. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlistSet = new Set(snapshot.watchlist);

  // Held-out split of the live peers, by slug hash: fit on one half, test on the other.
  const peers = livePeers(snapshot);
  const testPeers = peers.filter((p) => hash32(p.slug) % 2 === 0);
  const trainPeers = peers.filter((p) => hash32(p.slug) % 2 === 1);
  const trainCurve = fitSizeCurve(trainPeers.length >= 20 ? trainPeers : peers);
  const testActual = testPeers.map((p) => p.mcap_usd!);
  const testPred = testPeers.map((p) => fittedValue(p, trainCurve).fitted);
  const testFlat = testPeers.map((p) => p.tvl_usd * 0.25);
  const validation: Validation = {
    heldout_peers: testPeers.length,
    curve_median_miss: round4(medianMiss(testActual, testPred)),
    flat_median_miss: round4(medianMiss(testActual, testFlat)),
    odds_auc: 0,
    odds_brier: 0,
  };

  // Odds: fit on one hash-half of all protocols, test AUC/Brier on the other half.
  const oddsTrain = snapshot.protocols.filter((p) => hash32(p.slug) % 2 === 1);
  const oddsTest = snapshot.protocols.filter((p) => hash32(p.slug) % 2 === 0);
  const oddsModel = fitOdds(oddsTrain, snapshot.as_of);
  const testScores = oddsTest.map((p) => tokenOdds(p, snapshot.as_of, oddsModel));
  const testLabels = oddsTest.map((p) => (isPreToken(p) ? 0 : 1));
  validation.odds_auc = round4(auc(testScores, testLabels));
  validation.odds_brier = round4(
    testScores.reduce((t, s, i) => t + (s - testLabels[i]!) ** 2, 0) / testScores.length,
  );

  // Final fits on all the data.
  const curve = fitSizeCurve(peers);
  const odds = fitOdds(snapshot.protocols, snapshot.as_of);

  // The ranked set: the watchlist, then every other rankable pre-token protocol.
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const ranked = [...chosen.values()];

  const ranges = bootstrapRanges(ranked, peers, snapshot.as_of, odds);

  const scored = ranked.map((p) => {
    const { fitted, growthMult, categoryAdj } = fittedValue(p, curve);
    const o = tokenOdds(p, snapshot.as_of, odds);
    const ev = Math.max(1, Math.round(fitted * o));
    const age = ageDays(snapshot.as_of, p.listed_at);
    return { p, fitted, growthMult, categoryAdj, odds: o, ev, age };
  });
  scored.sort((a, b) => b.ev - a.ev || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const board: BoardRow[] = scored.map((s, i) => {
    const steps = farmSteps(s.p, s.age);
    const capital = capitalFor(s.p);
    const hold = holdDaysFor(s.age);
    const hours = 1 + Math.ceil(hold / 7) * 0.25;
    const range = ranges.get(s.p.slug) ?? { low: i + 1, high: i + 1 };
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
      age_days: s.age,
      implied_value_usd: s.ev,
      fitted_value_usd: Math.max(1, Math.round(s.fitted)),
      token_odds: round4(s.odds),
      rank_low: range.low,
      rank_high: range.high,
      model: {
        curve_intercept: round4(curve.intercept),
        curve_slope: round4(curve.slope),
        growth_multiplier: round4(s.growthMult),
        category_adjustment: round4(s.categoryAdj),
        age_days: s.age,
      },
      farm_steps: steps.map(stepText),
      farm_capital_usd: capital,
      farm_hours: round4(hours),
      verdict: verdictFor(s.ev, hours),
    };
  });

  // The live set, set aside: protocols that already record a token, by market cap.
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

  // The ledger: every one of the 758 protocols accounted for.
  const excluded = snapshot.protocols.filter((p) => isPreToken(p) && !chosen.has(p.slug));
  const ledger: Ledger = {
    protocols_total: snapshot.protocols.length,
    watchlist: snapshot.watchlist.length,
    ranked: board.length,
    live_set_aside: snapshot.protocols.filter((p) => !isPreToken(p)).length,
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

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watchlistSet.has(r.slug)).length,
    live_size: live.length,
    curve: {
      intercept: round4(curve.intercept),
      slope: round4(curve.slope),
      resid_sd: round4(curve.residSd),
      n: curve.n,
    },
    odds: { median_age_years: round4(odds.medianAgeYears) },
    validation,
    ledger,
    rows: board,
    live,
    peers: peers.map((p) => ({ slug: p.slug, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd! })),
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
    throw new Error('snapshot.json is not a JSON object');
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

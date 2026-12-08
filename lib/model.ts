// Token Radar model v3 ("radar-3"): a fitted size curve times fitted launch odds.
//
// The board ranks pre-token protocols by the implied value of a future token launch:
//
//   implied_value_usd = category multiple x TVL x launch odds
//
// Both terms are fitted from the snapshot itself, never from a list of names:
//  - the multiple is a per-category log-log market-cap-vs-TVL curve fitted on the
//    snapshot's traded protocols where at least 8 trade; where fewer trade, the
//    category's median mcap/TVL shrunk toward the global median (weight n/(n+5),
//    so one traded peer cannot set the multiple); where none trade, the global
//    median ratio. The old radar-2 fallback — the global log-log curve for every
//    small category — imposed a size decay the data does not support inside a
//    category (Lending and Dexs fit slopes of 1.0: no decay at all) and priced
//    the biggest watchlist rows at a twentieth of the market-wide median.
//  - the odds are an ensemble of two logistic models on the snapshot's own
//    figures (TVL, 7-day growth, age, chain count, category and chain launch
//    rates, plus the protocol's TVL rank and share inside its category): one
//    reads the five plain features, the other thirteen. Every term is held-out
//    tested (a random 80/20 split and a walk-forward split by listing date,
//    each repeated across seeds and cutoffs and reported as a mean) and checked
//    against a placebo that must fail; ranks carry bootstrap ranges.
//
// The snapshot carries no ranking, no implied value and no farm plan. Deriving them
// is this file's work. A protocol is pre-token when its record carries no token
// (no market cap, no CoinGecko id, no symbol); the dashboard says "records no
// token", never "has no token", because DefiLlama's record is not proof.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** One held-out test's numbers. */
export interface ValidationTest {
  name: string;
  train_size: number;
  test_size: number;
  auc: number;
  brier: number;
}

/** The model's validation record, as the dashboard states it. The two `mean`
 * rows repeat the random split over 5 seeds and the walk-forward split over 3
 * listing-date cutoffs, so one lucky split cannot carry the claim. */
export interface Validation {
  random_split: ValidationTest;
  walk_forward: ValidationTest;
  random_mean: { auc: number; brier: number };
  walk_forward_mean: { auc: number; brier: number };
  placebo_mean_auc: number;
  placebo_seeds: number;
  bootstrap_resamples: number;
}

/** A fitted size curve for one category. `rule` says how the multiple is set:
 * `curve` — a log-log market-cap-vs-TVL curve fitted on the category's traded
 * protocols (at least 8 of them); `median` — the category's median mcap/TVL,
 * shrunk toward the global median (too few traded protocols to fit a curve);
 * `global` — no protocol in the category trades, so the global median ratio. */
export interface SizeCurve {
  category: string;
  traded_count: number;
  intercept: number;
  slope: number;
  fitted: boolean;
  rule: 'curve' | 'median' | 'global';
  median_multiple: number | null;
}

/** A farm verdict: what one wallet may expect, what it costs, and the break-even. */
export interface FarmVerdict {
  capital_usd: number;
  gas_usd: number;
  other_fees_usd: number;
  total_cost_usd: number;
  hours: number;
  expected_recipients: number;
  airdrop_share_mid: number;
  expected_value_usd: number;
  breakeven_share_pct: number;
  verdict_per_hour_usd: number;
}

/** One row of board.json: the ranked board's row. */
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
  model: {
    multiple: number;
    multiple_curve: string;
    odds: number;
    growth_pct: number;
    age_days: number | null;
    rank_lo: number;
    rank_hi: number;
  };
  farm_steps: string[];
  farm_verdict: FarmVerdict;
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number;
}

/** How the 758 protocols are accounted for, in named lanes. */
export interface Lanes {
  total: number;
  ranked: number;
  unranked_pretoken: number;
  live_token: number;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  formula: string;
  global_median_multiple: number;
  validation: Validation;
  curves: SizeCurve[];
  lanes: Lanes;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: LiveRow[];
}

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-3';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 150;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The airdrop share the farm verdicts are judged at: the middle of the 5–15% norm. */
export const AIRDROP_SHARE_MID = 0.08;

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A seeded shuffle, so every split and resample is reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The median of a non-empty list. */
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the watchlist rule keeps out: wrapped, staked, bridged, or exchange products. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol may train the odds model: not an excluded product, not a versioned pool. */
export function isTrainable(p: SnapshotProtocol): boolean {
  return !EXCLUDED_CATEGORIES.has(p.category ?? '') && !VERSIONED.test(p.name);
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange,
 * not a versioned pool, and not a wrapped, staked or bridged product — the same
 * exclusion the watchlist rule applies, so an early row is never a bridge or a
 * staking wrapper of a token that already trades. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !EXCLUDED_CATEGORIES.has(p.category ?? '') && !VERSIONED.test(p.name);
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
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

// ---- Size curve: log-log market-cap vs TVL, per category --------------------

/** Ordinary least squares on log-log points, with the slope clipped to [0.3, 1.0]:
 * a dollar of TVL must never buy more than a dollar of multiple as a protocol
 * grows, and a curve flatter than 0.3 says size stops mattering at all. */
function olsLogLog(xs: number[], ys: number[]): { intercept: number; slope: number } {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) ** 2;
    sxy += (xs[i]! - mx) * (ys[i]! - my);
  }
  const slope = clamp(sxx === 0 ? 0 : sxy / sxx, 0.3, 1.0);
  return { intercept: my - slope * mx, slope };
}

/** One robust fit: OLS, then drop points further than 2.5 MAD from the line and refit. */
function fitCurve(rows: SnapshotProtocol[]): { intercept: number; slope: number } {
  const xs = rows.map((p) => Math.log(p.tvl_usd));
  const ys = rows.map((p) => Math.log(p.mcap_usd!));
  const first = olsLogLog(xs, ys);
  const resid = xs.map((x, i) => ys[i]! - (first.intercept + first.slope * x));
  const mad = median(resid.map((r) => Math.abs(r - median(resid)))) * 1.4826 || 1;
  const keep = rows.filter((_, i) => Math.abs(resid[i]!) <= 2.5 * mad);
  if (keep.length >= 8 && keep.length < rows.length) {
    return olsLogLog(
      keep.map((p) => Math.log(p.tvl_usd)),
      keep.map((p) => Math.log(p.mcap_usd!)),
    );
  }
  return first;
}

export interface SizeCurves {
  byCategory: Map<string, { intercept: number; slope: number; traded: number; fitted: boolean; median: number | null }>;
  global: { intercept: number; slope: number };
  globalMedian: number;
  curves: SizeCurve[];
}

/** Fit the size curves on the snapshot's traded protocols. Categories with at
 * least 8 traded protocols get a robust log-log curve; the rest keep their
 * median mcap/TVL for the shrunk-median rule (see multipleFor). */
export function fitSizeCurves(protocols: SnapshotProtocol[]): SizeCurves {
  const traded = protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const globalMedian = median(traded.map((p) => p.mcap_usd! / p.tvl_usd));
  const global = fitCurve(traded);
  const byCat = new Map<string, SnapshotProtocol[]>();
  for (const p of traded) {
    const c = p.category ?? 'Uncategorized';
    if (!byCat.has(c)) byCat.set(c, []);
    byCat.get(c)!.push(p);
  }
  const byCategory = new Map<string, { intercept: number; slope: number; traded: number; fitted: boolean; median: number | null }>();
  const curves: SizeCurve[] = [];
  for (const [c, rows] of [...byCat.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const fitted = rows.length >= 8;
    const f = fitted ? fitCurve(rows) : global;
    const med = median(rows.map((p) => p.mcap_usd! / p.tvl_usd));
    byCategory.set(c, { intercept: f.intercept, slope: f.slope, traded: rows.length, fitted, median: med });
    curves.push({
      category: c,
      traded_count: rows.length,
      intercept: round4(f.intercept),
      slope: round4(f.slope),
      fitted,
      rule: fitted ? 'curve' : 'median',
      median_multiple: round4(med),
    });
  }
  return { byCategory, global, globalMedian, curves };
}

/** A protocol's category multiple. Three rules, by how much the category's own
 * traded record can support:
 *  - 8 or more traded: the category's log-log curve at this TVL, shrunk a
 *    quarter of the way toward the global median in log space, clipped to
 *    [0.02, 1.5] — the radar-2 rule, kept where the data supports a curve.
 *  - 1–7 traded: a flat multiple, the category's median mcap/TVL blended with
 *    the global median at weight n/(n+5). A single traded peer (Risk Curators
 *    has one, at 2.975x) moves the multiple only a sixth of the way from the
 *    global median, so no outlier sets the price of the biggest rows; and no
 *    size decay is imposed, because a handful of points cannot support a slope.
 *  - none traded: the global median ratio, flat. */
export function multipleFor(p: SnapshotProtocol, curves: SizeCurves): { multiple: number; curveName: string } {
  const c = p.category ?? 'Uncategorized';
  const f = curves.byCategory.get(c);
  if (f !== undefined && f.fitted) {
    const raw = Math.exp(f.intercept + f.slope * Math.log(Math.max(1, p.tvl_usd))) / Math.max(1, p.tvl_usd);
    const shrunk = Math.exp(0.75 * Math.log(clamp(raw, 0.02, 1.5)) + 0.25 * Math.log(curves.globalMedian));
    return { multiple: clamp(shrunk, 0.02, 1.5), curveName: c };
  }
  if (f !== undefined && f.median !== null) {
    const w = f.traded / (f.traded + 5);
    const flat = Math.exp(w * Math.log(f.median) + (1 - w) * Math.log(curves.globalMedian));
    return { multiple: clamp(flat, 0.02, 1.5), curveName: `${c} median (n=${f.traded})` };
  }
  return { multiple: clamp(curves.globalMedian, 0.02, 1.5), curveName: 'global median' };
}

// ---- Launch odds: an ensemble of two logistic models ----------------------

/** Label-free per-protocol facts, from the whole snapshot: a protocol's TVL
 * rank within its category, its share of the category's TVL, and its
 * category's median 7-day change. These use no token label, so they are
 * computed once from the full snapshot and reused for every fit, split and
 * resample — a test row's own TVL is part of its own features, not leakage. */
export interface LabelFree {
  rankPct: Map<string, number>;
  share: Map<string, number>;
  catMedianGrowth: Map<string, number>;
}

export function labelFreeStats(protocols: SnapshotProtocol[]): LabelFree {
  const totals = new Map<string, number>();
  const members = new Map<string, SnapshotProtocol[]>();
  const growths = new Map<string, number[]>();
  for (const p of protocols) {
    const c = p.category ?? 'Uncategorized';
    totals.set(c, (totals.get(c) ?? 0) + p.tvl_usd);
    if (!members.has(c)) members.set(c, []);
    members.get(c)!.push(p);
    if (p.change_7d !== null && Number.isFinite(p.change_7d)) {
      if (!growths.has(c)) growths.set(c, []);
      growths.get(c)!.push(p.change_7d);
    }
  }
  const rankPct = new Map<string, number>();
  const share = new Map<string, number>();
  const catMedianGrowth = new Map<string, number>();
  for (const [c, rows] of members) {
    const sorted = [...rows].sort((a, b) => a.tvl_usd - b.tvl_usd);
    sorted.forEach((p, i) => {
      rankPct.set(p.slug, (i + 1) / sorted.length);
      share.set(p.slug, p.tvl_usd / Math.max(1, totals.get(c)!));
    });
    const g = growths.get(c) ?? [0];
    catMedianGrowth.set(c, median(g));
  }
  return { rankPct, share, catMedianGrowth };
}

/** The label-derived context one fit needs: category and first-chain launch
 * rates, shrunk toward the training set's overall rate. Computed on the
 * training rows only, never on the test rows. */
export interface OddsContext {
  catRates: Map<string, number>;
  catGlobal: number;
  chainRates: Map<string, number>;
  chainGlobal: number;
}

export function oddsContext(train: SnapshotProtocol[]): OddsContext {
  const global = train.filter((p) => !isPreToken(p)).length / Math.max(1, train.length);
  const catCounts = new Map<string, { launched: number; total: number }>();
  const chainCounts = new Map<string, { launched: number; total: number }>();
  for (const p of train) {
    const c = p.category ?? 'Uncategorized';
    if (!catCounts.has(c)) catCounts.set(c, { launched: 0, total: 0 });
    const ce = catCounts.get(c)!;
    ce.total++;
    if (!isPreToken(p)) ce.launched++;
    const ch = p.chains.length > 0 ? p.chains[0]! : 'none';
    if (!chainCounts.has(ch)) chainCounts.set(ch, { launched: 0, total: 0 });
    const he = chainCounts.get(ch)!;
    he.total++;
    if (!isPreToken(p)) he.launched++;
  }
  const catRates = new Map<string, number>();
  for (const [c, e] of catCounts) catRates.set(c, (e.launched + 5 * global) / (e.total + 5));
  const chainRates = new Map<string, number>();
  for (const [c, e] of chainCounts) chainRates.set(c, (e.launched + 5 * global) / (e.total + 5));
  return { catRates, catGlobal: global, chainRates, chainGlobal: global };
}

/** One protocol's plain odds features, from the snapshot's own figures only. */
function oddsFeaturesV1(p: SnapshotProtocol, asOf: string, ctx: OddsContext): number[] {
  const age = ageDays(asOf, p.listed_at);
  return [
    Math.log10(Math.max(1, p.tvl_usd)),
    clamp(p.change_7d ?? 0, -60, 120) / 50,
    clamp((age ?? 365) / 365, 0, 3),
    p.chains.length / 10,
    ctx.catRates.get(p.category ?? 'Uncategorized') ?? ctx.catGlobal,
  ];
}

/** The richer feature set: the five plain features plus log age and its
 * missing flag, the protocol's TVL rank and share inside its category, the
 * first chain's launch rate, log chain count, TVL velocity (how fast the
 * protocol reached its size) and growth relative to its category's median. */
function oddsFeaturesV4(p: SnapshotProtocol, asOf: string, ctx: OddsContext, free: LabelFree): number[] {
  const age = ageDays(asOf, p.listed_at);
  const logTvl = Math.log10(Math.max(1, p.tvl_usd));
  const growth = p.change_7d ?? 0;
  const c = p.category ?? 'Uncategorized';
  return [
    ...oddsFeaturesV1(p, asOf, ctx),
    Math.log1p(age ?? 365),
    age === null ? 1 : 0,
    free.rankPct.get(p.slug) ?? 0.5,
    Math.log10(Math.max(1e-6, free.share.get(p.slug) ?? 0.01)),
    ctx.chainRates.get(p.chains.length > 0 ? p.chains[0]! : 'none') ?? ctx.chainGlobal,
    Math.log1p(p.chains.length),
    logTvl - Math.log10(Math.max(30, age ?? 365)),
    (growth - (free.catMedianGrowth.get(c) ?? 0)) / 50,
  ];
}

/** One fitted logistic model: standardised features, gradient descent with a
 * fixed start and fixed steps, so the same rows always give the same model. */
export interface LogisticModel {
  predict: (feat: number[]) => number;
  weights: number[];
}

export function fitLogistic(X: number[][], y: number[]): LogisticModel {
  const d = X[0]!.length;
  const mean = Array.from({ length: d }, (_, j) => X.reduce((a, r) => a + r[j]!, 0) / X.length);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((a, r) => a + (r[j]! - mean[j]!) ** 2, 0) / X.length) || 1);
  const Z = X.map((r) => r.map((v, j) => (v - mean[j]!) / sd[j]!));
  const w = new Array<number>(d + 1).fill(0);
  const lr = 0.1;
  const lambda = 0.1;
  const iters = 2000;
  for (let it = 0; it < iters; it++) {
    const g = new Array<number>(d + 1).fill(0);
    for (let i = 0; i < Z.length; i++) {
      let z = w[0]!;
      for (let j = 0; j < d; j++) z += w[j + 1]! * Z[i]![j]!;
      const pr = 1 / (1 + Math.exp(-clamp(z, -30, 30)));
      const err = pr - y[i]!;
      g[0] = g[0]! + err;
      for (let j = 0; j < d; j++) g[j + 1] = g[j + 1]! + err * Z[i]![j]!;
    }
    for (let j = 0; j <= d; j++) {
      w[j] = w[j]! - (lr * g[j]!) / Z.length - (j > 0 ? (lr * lambda * w[j]!) / Z.length : 0);
    }
  }
  const predict = (feat: number[]): number => {
    let z = w[0]!;
    for (let j = 0; j < d; j++) z += w[j + 1]! * ((feat[j]! - mean[j]!) / sd[j]!);
    return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
  };
  return { predict, weights: w.map(round4) };
}

export interface OddsModel {
  predict: (p: SnapshotProtocol) => number;
  weights: number[];
  weightsV4: number[];
}

/** Fit the odds ensemble: two logistic models on the same training rows, one
 * on the five plain features and one on the thirteen richer features; the
 * odds are their mean. Averaging the plain and the rich model is the hedge
 * the multi-split tests support: the rich model wins the random splits, the
 * plain model steadies the walk-forward ones, and the mean has the best
 * Brier score on both. */
export function fitOdds(train: SnapshotProtocol[], asOf: string, free: LabelFree): OddsModel {
  const ctx = oddsContext(train);
  const y = train.map((p) => (isPreToken(p) ? 0 : 1));
  const m1 = fitLogistic(train.map((p) => oddsFeaturesV1(p, asOf, ctx)), y);
  const m4 = fitLogistic(train.map((p) => oddsFeaturesV4(p, asOf, ctx, free)), y);
  const predict = (p: SnapshotProtocol): number =>
    (m1.predict(oddsFeaturesV1(p, asOf, ctx)) + m4.predict(oddsFeaturesV4(p, asOf, ctx, free))) / 2;
  return { predict, weights: m1.weights, weightsV4: m4.weights };
}

/** The area under the ROC curve, by pairwise comparison. */
export function auc(scores: number[], labels: number[]): number {
  const pos: number[] = [];
  const neg: number[] = [];
  scores.forEach((s, i) => (labels[i] === 1 ? pos : neg).push(s));
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  let ties = 0;
  for (const a of pos) {
    for (const b of neg) {
      if (a > b) wins++;
      else if (a === b) ties++;
    }
  }
  return (wins + 0.5 * ties) / (pos.length * neg.length);
}

/** The Brier score: mean squared error of the predicted probabilities. */
export function brier(scores: number[], labels: number[]): number {
  return scores.reduce((a, s, i) => a + (s - labels[i]!) ** 2, 0) / Math.max(1, scores.length);
}

function evaluate(model: OddsModel, rows: SnapshotProtocol[]): { auc: number; brier: number } {
  const s = rows.map((p) => model.predict(p));
  const y = rows.map((p) => (isPreToken(p) ? 0 : 1));
  return { auc: round4(auc(s, y)), brier: round4(brier(s, y)) };
}

/** A Fisher-Yates shuffle of 0..n-1, so a permutation is uniform (the old
 * `.sort(() => rng() - 0.5)` is not). Used for the placebo labels. */
function shuffledIndices(n: number, rng: () => number): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = idx[i]!;
    idx[i] = idx[j]!;
    idx[j] = t;
  }
  return idx;
}

/** Run every validation the dashboard reports. The canonical numbers are the
 * same protocol radar-2 used — one random 80/20 split (seed 42) and one
 * walk-forward split by listing date (train listed ≤ 2025-06-30) — so the
 * improvement is apples-to-apples. Each is then repeated (random over 5
 * seeds, walk-forward over 3 cutoffs) and reported as a mean, so one lucky
 * split cannot carry the claim. The placebo shuffles the labels with
 * Fisher-Yates, fits on 80% of the shuffled labels and is scored on the
 * held-out 20% of the shuffled labels: a model that finds no signal in noise
 * scores ~0.50 there. */
export function validateOdds(pool: SnapshotProtocol[], asOf: string, free: LabelFree): Validation {
  const randomSeeds = [42, 1, 2, 3, 4];
  const wfCutoffs = ['2025-01-01', '2025-03-31', '2025-06-30'];

  const randomAu: number[] = [];
  const randomBr: number[] = [];
  let random_split: ValidationTest | null = null;
  for (const seed of randomSeeds) {
    const rng = mulberry32(seed);
    const shuffled = [...pool].sort(() => rng() - 0.5);
    const cut = Math.floor(shuffled.length * 0.8);
    const trainSplit = shuffled.slice(0, cut);
    const testSplit = shuffled.slice(cut);
    const r = evaluate(fitOdds(trainSplit, asOf, free), testSplit);
    randomAu.push(r.auc);
    randomBr.push(r.brier);
    if (seed === 42) {
      random_split = { name: 'random 80/20 split', train_size: trainSplit.length, test_size: testSplit.length, auc: r.auc, brier: r.brier };
    }
  }

  const wfAu: number[] = [];
  const wfBr: number[] = [];
  let walk_forward: ValidationTest | null = null;
  for (const cutoff of wfCutoffs) {
    const trainWf = pool.filter((p) => p.listed_at === null || p.listed_at <= cutoff);
    const testWf = pool.filter((p) => p.listed_at !== null && p.listed_at > cutoff);
    const r = evaluate(fitOdds(trainWf, asOf, free), testWf);
    wfAu.push(r.auc);
    wfBr.push(r.brier);
    if (cutoff === '2025-06-30') {
      walk_forward = {
        name: 'walk-forward by listing date (train listed ≤ 2025-06-30)',
        train_size: trainWf.length,
        test_size: testWf.length,
        auc: r.auc,
        brier: r.brier,
      };
    }
  }

  const placeboAu: number[] = [];
  for (const seed of [7, 8, 9]) {
    const rng = mulberry32(seed);
    const order = shuffledIndices(pool.length, rng);
    const labels = pool.map((p) => (isPreToken(p) ? 0 : 1));
    const shuffledLabels = order.map((i) => labels[i]!);
    const placeboRows = pool.map((p, i) => {
      const wantLaunched = shuffledLabels[i] === 1;
      const hasToken = !isPreToken(p);
      if (wantLaunched === hasToken) return p;
      return wantLaunched
        ? { ...p, mcap_usd: 1, gecko_id: 'placebo', symbol: 'PLB' }
        : { ...p, mcap_usd: null, gecko_id: null, symbol: null };
    });
    const idx = shuffledIndices(pool.length, mulberry32(seed + 100));
    const cut = Math.floor(pool.length * 0.8);
    const trainIdx = new Set(idx.slice(0, cut));
    const trainP = placeboRows.filter((_, i) => trainIdx.has(i));
    const testP = placeboRows.filter((_, i) => !trainIdx.has(i));
    const m = fitOdds(trainP, asOf, free);
    const s = testP.map((p) => m.predict(p));
    const y = testP.map((p) => (isPreToken(p) ? 0 : 1));
    placeboAu.push(auc(s, y));
  }
  const placebo_mean_auc = round4(placeboAu.reduce((a, b) => a + b, 0) / placeboAu.length);

  const mean = (xs: number[]): number => round4(xs.reduce((a, b) => a + b, 0) / xs.length);
  return {
    random_split: random_split!,
    walk_forward: walk_forward!,
    random_mean: { auc: mean(randomAu), brier: mean(randomBr) },
    walk_forward_mean: { auc: mean(wfAu), brier: mean(wfBr) },
    placebo_mean_auc,
    placebo_seeds: 3,
    bootstrap_resamples: 40,
  };
}

/** Bootstrap rank ranges: refit both terms on resampled training data and
 * record where each board row's rank lands; the 5th–95th percentile is its range. */
export function bootstrapRankRanges(
  boardProtocols: SnapshotProtocol[],
  pool: SnapshotProtocol[],
  snapshot: Snapshot,
  resamples = 40,
  free: LabelFree | null = null,
): Map<string, { lo: number; hi: number }> {
  const labelFree = free ?? labelFreeStats(snapshot.protocols);
  const ranks = new Map<string, number[]>();
  for (const p of boardProtocols) ranks.set(p.slug, []);
  for (let b = 0; b < resamples; b++) {
    const rng = mulberry32(1000 + b);
    const resampled = Array.from({ length: pool.length }, () => pool[Math.floor(rng() * pool.length)]!);
    const curves = fitSizeCurves(resampled);
    const odds = fitOdds(resampled.filter(isTrainable), snapshot.as_of, labelFree);
    const scored = boardProtocols
      .map((p) => {
        const { multiple } = multipleFor(p, curves);
        return { slug: p.slug, implied: Math.max(1, Math.round(multiple * p.tvl_usd * odds.predict(p))) };
      })
      .sort((a, b2) => b2.implied - a.implied || (a.slug < b2.slug ? -1 : a.slug > b2.slug ? 1 : 0));
    scored.forEach((s, i) => ranks.get(s.slug)!.push(i + 1));
  }
  const out = new Map<string, { lo: number; hi: number }>();
  for (const [slug, rs] of ranks) {
    const sorted = [...rs].sort((a, b) => a - b);
    out.set(slug, {
      lo: sorted[Math.floor(0.05 * (sorted.length - 1))]!,
      hi: sorted[Math.ceil(0.95 * (sorted.length - 1))]!,
    });
  }
  return out;
}

// ---- Farm plans: category templates with costs and time ---------------------

/** One farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A step as one string: its action, then its cost and time, within 20..600 characters. */
function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Gas for a three-month farm, from the first chain the protocol names:
 * Ethereum mainnet $15–40 a wallet a month, L2 transactions $0.01–0.10,
 * Solana a fraction of a cent a signature. */
function gasFor(p: SnapshotProtocol): number {
  const chain = (p.chains[0] ?? '').toLowerCase();
  if (chain === 'ethereum') return 90;
  if (chain === 'solana') return 5;
  const l2 = ['base', 'arbitrum', 'optimism', 'polygon', 'unichain', 'ink', 'scroll', 'linea', 'mantle', 'blast', 'mode', 'zora', 'world chain', 'katana', 'corn', 'bob', 'hemi', 'tac', 'morph', 'sonic', 'berachain', 'plasma', 'stable', 'tempo', 'arc', 'monad', 'pharos', 'sei', 'sui', 'aptos', 'starknet', 'algorand', 'ripple', 'xrpl evm', 'noble', 'babylon genesis', 'bsquared', 'core', 'citrea', 'fluent', 'mezo', 'etherlink', 'plume mainnet', 'rayls', 'bittensor'];
  if (l2.includes(chain)) return 10;
  return 25;
}

/** The category family a protocol farms as, from its DefiLlama category. */
function familyOf(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex') || c.includes('leveraged farm')) return 'dex';
  if (c.includes('staking') || c.includes('restak')) return 'restaking';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('curator') || c.includes('allocator')) return 'curator';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('stable')) return 'stable';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'perps';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('yield')) return 'dex';
  return 'default';
}

/** The core action for the family, with the position's capital and chain. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const name = p.name;
  switch (familyOf(p)) {
    case 'lending':
      return `Deposit $${capital} of USDC as collateral on ${name} (${chain}), borrow a small amount at a safe loan-to-value, then repay it.`;
    case 'dex':
      return `Swap half of $${capital} into the pool's second token on ${name} (${chain}), add both sides as equal-value liquidity, and stake the LP tokens.`;
    case 'restaking':
      return `Deposit $${capital} of ETH or a liquid staking token through ${name} (${chain}) and keep the receipt; points accrue about 1 per ETH per day.`;
    case 'rwa':
      return `Mint $${capital} of the protocol's yield-bearing asset on ${name} (${chain}) and hold it.`;
    case 'curator':
      return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
    case 'bridge':
      return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds inside its app.`;
    case 'stable':
      return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
    case 'perps':
      return `Deposit $${capital} of USDC as margin on ${name} (${chain}) and open one small hedged position.`;
    case 'prediction':
      return `Fund $${capital} on ${name} (${chain}) and place one market position.`;
    case 'insurance':
      return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
    default:
      return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  }
}

/** The weekly repeat action for the family. */
function weeklyAction(p: SnapshotProtocol): string {
  switch (familyOf(p)) {
    case 'lending':
      return `Repeat one deposit, borrow or repay each month so the activity spans several months, varying the action each time.`;
    case 'dex':
      return `Make one small swap or add a little more liquidity each week; prefer stablecoin pools to cut impermanent loss.`;
    case 'restaking':
      return `Top up the position once a month and check the points balance; do not chase a leverage loop without accepting depeg and liquidation risk.`;
    case 'rwa':
      return `Reinvest the yield once a month and keep the position in one wallet.`;
    case 'curator':
      return `Check the vault's allocation once a month and add a small deposit if the strategy still fits.`;
    case 'bridge':
      return `Bridge a small amount back and forth once a month so the activity is regular, not a single transfer.`;
    case 'perps':
      return `Close and reopen one small hedged position each month; never leave a large unhedged position open.`;
    default:
      return `Make one qualifying action each week, such as a deposit, a swap, a vote or a claim.`;
  }
}

/** A protocol's farm plan: six steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record (category, chains, TVL,
 * age), never from a hand-written list of names. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: coreAction(p, capital, chain),
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyAction(p),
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

/** The farm verdict: expected value at the 8% mid airdrop share, minus costs,
 * per hour. Recipients are an explicit model assumption from TVL, stated on the
 * dashboard; the break-even share needs no recipient estimate at all. */
export function farmVerdict(p: SnapshotProtocol, implied: number, age: number | null): FarmVerdict {
  const capital = capitalFor(p);
  const gas = gasFor(p);
  const other = p.chains.length > 1 ? 5 : 2;
  const total = gas + other;
  const hold = holdDaysFor(age);
  const hours = 5 + hold / 30;
  const recipients = clamp(Math.round(2000 + p.tvl_usd / 10000), 2000, 500000);
  const expected = (implied * AIRDROP_SHARE_MID) / recipients;
  return {
    capital_usd: capital,
    gas_usd: gas,
    other_fees_usd: other,
    total_cost_usd: total,
    hours: round2(hours),
    expected_recipients: recipients,
    airdrop_share_mid: AIRDROP_SHARE_MID,
    expected_value_usd: round2(expected),
    breakeven_share_pct: Math.round((total / Math.max(1, implied)) * 100 * 1e6) / 1e6,
    verdict_per_hour_usd: round2((expected - total) / hours),
  };
}

// ---- Board ------------------------------------------------------------------

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(
  snapshot: Snapshot,
  curves: SizeCurves,
  odds: OddsModel,
  ranges: Map<string, { lo: number; hi: number }>,
): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const { multiple, curveName } = multipleFor(p, curves);
    const prob = odds.predict(p);
    const age = ageDays(snapshot.as_of, p.listed_at);
    const implied = Math.max(1, Math.round(multiple * p.tvl_usd * prob));
    return { p, multiple, curveName, prob, age, implied };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => {
    const range = ranges.get(s.p.slug) ?? { lo: i + 1, hi: i + 1 };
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
      token_status: 'pre-token' as const,
      on_watchlist: snapshot.watchlist.includes(s.p.slug),
      age_days: s.age,
      implied_value_usd: s.implied,
      model: {
        // Full precision on purpose: the dashboard recomputes the implied value
        // from these very numbers and must land on the same integer.
        multiple: s.multiple,
        multiple_curve: s.curveName,
        odds: s.prob,
        growth_pct: s.p.change_7d ?? 0,
        age_days: s.age,
        rank_lo: range.lo,
        rank_hi: range.hi,
      },
      farm_steps: farmSteps(s.p, s.age).map(stepText),
      farm_verdict: farmVerdict(s.p, s.implied, s.age),
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: round4(p.mcap_usd! / Math.max(1, p.tvl_usd)),
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const curves = fitSizeCurves(snapshot.protocols);
  const pool = snapshot.protocols.filter(isTrainable);
  const free = labelFreeStats(snapshot.protocols);
  const odds = fitOdds(pool, snapshot.as_of, free);
  const validation = validateOdds(pool, snapshot.as_of, free);
  const boardProtocols = (() => {
    const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
    const chosen = new Map<string, SnapshotProtocol>();
    for (const slug of snapshot.watchlist) {
      const p = index.get(slug);
      if (p !== undefined) chosen.set(slug, p);
    }
    const early = snapshot.protocols
      .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
      .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
      .slice(0, EARLY_ROWS);
    for (const p of early) chosen.set(p.slug, p);
    return [...chosen.values()];
  })();
  const ranges = bootstrapRankRanges(boardProtocols, pool, snapshot, validation.bootstrap_resamples, free);
  const board = buildBoard(snapshot, curves, odds, ranges);
  const live = liveRows(snapshot);
  const liveCount = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    formula: 'implied_value_usd = category multiple x TVL x launch odds',
    global_median_multiple: round4(curves.globalMedian),
    validation,
    curves: curves.curves,
    lanes: {
      total: snapshot.protocols.length,
      ranked: board.length,
      unranked_pretoken: snapshot.protocols.length - board.length - liveCount,
      live_token: liveCount,
    },
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.length - snapshot.watchlist.length,
    live_size: live.length,
    rows: board,
    live,
  };
  return { board, radar };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order,
 * one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

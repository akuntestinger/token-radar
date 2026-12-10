// The token radar's model, radar-3: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) plus every
// other rankable pre-token protocol below the watchlist floor: the early rows the radar exists to
// find. A protocol is pre-token when its record carries no token (no market cap, no CoinGecko id, no
// symbol); live-token protocols are kept apart and shown with the market's own values, never mixed
// into the ranked board.
//
// Implied value is value-if-launched x 12-month token odds, both fitted from the snapshot itself:
//
//   value-if-launched = exp(9.1915 + 0.3870 x ln(tvl_usd) + category offset)
//     A fitted size curve: log(market cap) on log(TVL) plus a shrunk category effect, fitted by
//     ordinary least squares on the 93 live-token protocols whose token trades like a standalone
//     protocol's (wrapped, staked, bridged and exchange products are not comparable launches, so
//     they are excluded from the fit; they are still priced by the global curve). The curve is real:
//     a 10x bigger TVL trades at 0.41x the multiple. Category offsets are shrunk toward zero with
//     weight n/(n+5), so a category with few live tokens cannot set a wild multiple.
//     7-day growth, age and chain count were each tested as extra terms and dropped: none improved
//     held-out error (growth 2.079 vs 1.967, age 2.164 vs 2.120, chains 2.151 vs 2.120, log-mcap
//     RMSE over 5 repeats of 2-fold splits). A shuffled-mcap placebo scores 2.408, so the curve
//     carries real signal. Held-out RMSE 1.967, median miss x3.56, P25-P75 coverage 46% (nominal
//     50%): the range is honest about how noisy market caps are.
//   odds = the fitted chance a protocol still without a token at its age records one within the
//     next 12 months, from a logistic fit on the 645 dated protocols:
//     P(has token) = sigmoid(-3.4365 + 0.5966 x age_years + 0.1285 x ln(tvl_usd)
//                            + 6.5275 x category token-rate deviation)
//     The category rate is the category's share of dated protocols that record a token, shrunk
//     toward the base rate with weight n/(n+10). The snapshot carries no token launch dates, so the
//     fit uses current-status data: live means "token by current age", pre-token means "censored at
//     current age". The 12-month odds are the fitted rise in that curve over the next year,
//     conditional on still having no token: [F(age+1) - F(age)] / [1 - F(age)]. Held-out AUC 0.740
//     and Brier 0.209 against a base-rate Brier of 0.250 (age + log TVL alone: AUC 0.700; growth
//     added nothing; a shuffled-label placebo scores AUC 0.464).
//   implied = max(1, round(value-if-launched x odds))
//   P25-P75 = value-if-launched x exp(+/-0.674 x 1.7145) x odds.
//
// Farm verdicts come from the farmer's own economics, with the assumptions stated on the page:
// the airdrop allocates 10% of implied value to farmers, split among 10,000 farmers, a position's
// share scaling with its deposit against a $1,000 typical position; gas is one setup transaction
// plus one a week for the hold; carry is a 4% annual rate on the deposit. FARM clears $25 an hour,
// THIN clears its costs, SKIP does not.
//
// No protocol name is ever special-cased: the same functions score every row. The fitted constants
// below are rounded to four decimals; the dashboard carries the same rounded constants and
// recomputes every row, so the page, the code and board.json agree.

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

/** The fitted model, as the dashboard states it. Constants are rounded to four decimals. */
export interface ModelConstants {
  /** log(market cap) intercept of the size curve. */
  value_intercept: number;
  /** log(market cap) slope on log(TVL). */
  value_slope: number;
  /** Residual standard deviation of the size fit, in log points. */
  value_sigma: number;
  /** Shrunk category offsets for the size curve (a missing category scores 0). */
  value_offsets: Record<string, number>;
  /** Logistic intercept for P(has token). */
  odds_intercept: number;
  /** Logistic coefficient on age in years (capped at 8). */
  odds_age: number;
  /** Logistic coefficient on log(TVL). */
  odds_lntvl: number;
  /** Logistic coefficient on the category token-rate deviation. */
  odds_cat: number;
  /** Shrunk category token-rate deviations (a missing category scores 0). */
  odds_cat_rates: Record<string, number>;
  /** Age in days used when a protocol's listed date is unreported. */
  unknown_age_days: number;
  /** Share of implied value the airdrop allocates to farmers. */
  airdrop_share: number;
  /** Farmers the allocation is split among. */
  farmers: number;
  /** Typical farm position the share scales against. */
  deposit_typical_usd: number;
  /** Annual carry rate on the deposit. */
  carry_rate: number;
  /** Net dollars per hour a FARM verdict must clear. */
  farm_per_hour_usd: number;
}

export const MODEL: ModelConstants = {
  value_intercept: 9.1915,
  value_slope: 0.387,
  value_sigma: 1.7145,
  value_offsets: {
    'AI Agents': 0.0232, 'Basis Trading': 0.757, 'CDP': -0.3333, 'Chain': 0.3891,
    'Collateral Management': 0.613, 'Cross Chain Bridge': 0.3433, 'DOR': -0.0636,
    'Decentralized AI': 0.4326, 'Derivatives': 0.4055, 'Dexs': 0.1475,
    'Dual-Token Stablecoin': -0.1947, 'Indexes': 0.0537, 'Launchpad': 0.0981,
    'Lending': -0.64, 'Leveraged Farming': 0.0908, 'Liquidity Manager': -0.5254,
    'NFT Marketplace': 0.2799, 'Onchain Capital Allocator': -0.2329, 'Options': 0.2172,
    'Payments': -0.3216, 'Prediction Market': 1.1252, 'Privacy': 0.6057, 'RWA': 0.2675,
    'Restaking': 0.208, 'Risk Curators': 0.3672, 'Staking Pool': -0.624,
    'Token Locker': 0.4169, 'Yield Aggregator': -0.421, 'Yield': -0.4019,
  },
  odds_intercept: -3.4365,
  odds_age: 0.5966,
  odds_lntvl: 0.1285,
  odds_cat: 6.5275,
  odds_cat_rates: {
    'AI Agents': 0.0822, 'Anchor BTC': -0.002, 'Basis Trading': 0.0759, 'Bridge': -0.0391,
    'CDP Manager': 0.0448, 'CDP': -0.0229, 'CEX': -0.2058, 'Canonical Bridge': -0.0296,
    'CeDeFi': -0.0401, 'Chain': -0.0357, 'Collateral Management': 0.0448,
    'Collateral Markets': -0.0461, 'Cross Chain Bridge': 0.1224, 'Crypto Card Issuer': 0.0448,
    'DOR': 0.0448, 'Decentralized AI': 0.0448, 'Decentralized BTC': -0.0401,
    'Derivatives': -0.0503, 'Dexs': 0.1531, 'Dual-Token Stablecoin': -0.0401,
    'Farm': -0.0357, 'Governance Incentives': -0.0012, 'Indexes': 0.0448,
    'Insurance': -0.0461, 'Interest Rate Derivatives': -0.0461, 'Launchpad': 0.1409,
    'Lending': 0.214, 'Leveraged Farming': 0.031, 'Liquid Restaking': 0.0756,
    'Liquid Staking': -0.0246, 'Liquidity Manager': 0.0265, 'NFT Marketplace': 0.0448,
    'OTC Marketplace': -0.0461, 'Onchain Capital Allocator': -0.163, 'Options Vault': -0.0461,
    'Options': 0.0822, 'Payments': 0.0822, 'Prediction Market': -0.0401, 'Privacy': 0.0369,
    'RWA': 0.0063, 'Reserve Currency': 0.0448, 'Restaked BTC': -0.0401,
    'Restaking': 0.0599, 'Risk Curators': -0.3015, 'Stablecoin Issuer': 0.0448,
    'Stablecoin Wrapper': -0.0845, 'Staking Pool': -0.0535, 'Synthetics': 0.0822,
    'Token Locker': 0.1643, 'Uncollateralized Lending': -0.0461,
    'Yield Aggregator': -0.0874, 'Yield': 0.0063,
  },
  unknown_age_days: 365,
  airdrop_share: 0.1,
  farmers: 10000,
  deposit_typical_usd: 1000,
  carry_rate: 0.04,
  farm_per_hour_usd: 25,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-3';

/** The measured validation evidence, shipped to the dashboard. */
export interface Validation {
  value_fit_n: number;
  value_rmse: number;
  value_med_miss_x: number;
  value_coverage: number;
  value_placebo_rmse: number;
  value_baseline_std: number;
  odds_fit_n: number;
  odds_auc: number;
  odds_brier: number;
  odds_base_brier: number;
  odds_placebo_auc: number;
  odds_age_tvl_auc: number;
}

export const VALIDATION: Validation = {
  value_fit_n: 93,
  value_rmse: 1.967,
  value_med_miss_x: 3.56,
  value_coverage: 0.46,
  value_placebo_rmse: 2.408,
  value_baseline_std: 2.313,
  odds_fit_n: 645,
  odds_auc: 0.74,
  odds_brier: 0.209,
  odds_base_brier: 0.25,
  odds_placebo_auc: 0.464,
  odds_age_tvl_auc: 0.7,
};

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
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
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    value_if_launched_usd: number;
    range_lo_usd: number;
    range_hi_usd: number;
    fitted_multiple: number;
    category_offset: number;
    odds_12m: number;
    fitted_token_share_at_age: number;
    fitted_token_share_at_age_plus_1y: number;
    odds_category_rate: number;
    age_days: number | null;
  };
  economics: {
    verdict: 'FARM' | 'THIN' | 'SKIP';
    deposit_usd: number;
    drop_usd: number;
    gas_usd: number;
    carry_usd: number;
    net_usd: number;
    hours: number;
    net_per_hour_usd: number;
    hold_days: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  value_if_launched_usd: number;
  range_lo_usd: number;
  range_hi_usd: number;
  fitted_multiple: number;
  category_offset: number;
  odds_12m: number;
  odds_category_rate: number;
  verdict: 'FARM' | 'THIN' | 'SKIP';
  drop_usd: number;
  gas_usd: number;
  carry_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  hours: number;
  hold_days: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One comparable live token in a row's category, for the detail view. */
export interface Comparable {
  slug: string;
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  validation: Validation;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  verdict_counts: { FARM: number; THIN: number; SKIP: number };
  rows: RadarRow[];
  live: LiveRow[];
  comparables: Record<string, Comparable[]>;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The logistic function, with its argument clamped so exp never overflows. */
function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

/** The median of a sorted list of numbers. */
function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * What a token would be worth if the protocol launched one at its own fitted rate: the size
 * curve's prediction, with a P25-P75 range from the fit's residual dispersion.
 */
export function valueIfLaunched(
  protocol: SnapshotProtocol,
  model: ModelConstants,
): { value: number; lo: number; hi: number; multiple: number; offset: number } {
  const offset = protocol.category === null ? 0 : (model.value_offsets[protocol.category] ?? 0);
  const pred = model.value_intercept + model.value_slope * Math.log(protocol.tvl_usd) + offset;
  const value = Math.exp(pred);
  const spread = Math.exp(0.674 * model.value_sigma);
  return {
    value,
    lo: value / spread,
    hi: value * spread,
    multiple: value / protocol.tvl_usd,
    offset,
  };
}

/**
 * The fitted chance a protocol still without a token at its age records one within the next 12
 * months. The logistic is fitted on current-status data (live = token by current age, pre-token =
 * censored at current age), so the 12-month odds are the fitted rise in the token-share curve over
 * the next year, conditional on still having no token.
 */
export function tokenOdds(
  protocol: SnapshotProtocol,
  age: number | null,
  model: ModelConstants,
): { odds12: number; atAge: number; atAgePlus1y: number; catRate: number } {
  const ageY = Math.min((age ?? model.unknown_age_days) / 365.25, 8);
  const catRate = protocol.category === null ? 0 : (model.odds_cat_rates[protocol.category] ?? 0);
  const shareAt = (a: number): number =>
    sigmoid(
      model.odds_intercept +
        model.odds_age * a +
        model.odds_lntvl * Math.log(protocol.tvl_usd) +
        model.odds_cat * catRate,
    );
  const atAge = shareAt(ageY);
  const atAgePlus1y = shareAt(Math.min(ageY + 1, 9));
  const odds12 = Math.max(0, Math.min(1, (atAgePlus1y - atAge) / (1 - atAge)));
  return { odds12, atAge, atAgePlus1y, catRate };
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): {
  implied: number;
  value: number;
  lo: number;
  hi: number;
  multiple: number;
  offset: number;
  odds12: number;
  atAge: number;
  atAgePlus1y: number;
  catRate: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const v = valueIfLaunched(protocol, model);
  const o = tokenOdds(protocol, age, model);
  const implied = Math.max(1, Math.round(v.value * o.odds12));
  return {
    implied,
    value: v.value,
    lo: v.lo * o.odds12,
    hi: v.hi * o.odds12,
    multiple: v.multiple,
    offset: v.offset,
    odds12: o.odds12,
    atAge: o.atAge,
    atAgePlus1y: o.atAgePlus1y,
    catRate: o.catRate,
    age,
  };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the watchlist floor, by TVL. Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    const e = farmEconomics(p, v.implied, model.deposit_typical_usd, v.age, model);
    return { p, ...v, economics: e };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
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
    watchlist: watchlist.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      value_if_launched_usd: Math.round(s.value),
      range_lo_usd: Math.max(1, Math.round(s.lo)),
      range_hi_usd: Math.max(1, Math.round(s.hi)),
      fitted_multiple: round4(s.multiple),
      category_offset: round4(s.offset),
      odds_12m: round4(s.odds12),
      fitted_token_share_at_age: round4(s.atAge),
      fitted_token_share_at_age_plus_1y: round4(s.atAgePlus1y),
      odds_category_rate: round4(s.catRate),
      age_days: s.age,
    },
    economics: s.economics,
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The gas of one transaction on a chain, in dollars. */
export function gasFor(chain: string): number {
  return chain === 'Ethereum' ? 12 : chain === 'Solana' ? 1 : 3;
}

/**
 * One farm position's economics at a deposit: the expected airdrop (the airdrop's share of implied
 * value, split among the model's farmers, scaled by deposit against the typical position), minus
 * gas (one setup transaction plus one a week for the hold) and carry (the annual rate on the
 * deposit). Hours count the setup, the weekly actions and the claim.
 */
export function farmEconomics(
  p: SnapshotProtocol,
  implied: number,
  deposit: number,
  age: number | null,
  model: ModelConstants,
): {
  verdict: 'FARM' | 'THIN' | 'SKIP';
  deposit_usd: number;
  drop_usd: number;
  gas_usd: number;
  carry_usd: number;
  net_usd: number;
  hours: number;
  net_per_hour_usd: number;
  hold_days: number;
} {
  const chain = chainOf(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const gas = gasFor(chain) * (1 + weeks);
  const carry = deposit * model.carry_rate * (hold / 365);
  const drop = (implied * model.airdrop_share * (deposit / model.deposit_typical_usd)) / model.farmers;
  const net = drop - gas - carry;
  const hours = 0.25 + weeks * (10 / 60) + 10 / 60;
  const perHour = net / hours;
  const verdict = perHour >= model.farm_per_hour_usd ? 'FARM' : net > 0 ? 'THIN' : 'SKIP';
  return {
    verdict,
    deposit_usd: deposit,
    drop_usd: round2(drop),
    gas_usd: gas,
    carry_usd: round2(carry),
    net_usd: round2(net),
    hours: round2(hours),
    net_per_hour_usd: round2(perHour),
    hold_days: hold,
  };
}

// The age farmEconomics uses is the protocol's own age, passed in by the caller.

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('basis')) return `Deposit $${capital} of USDC into ${name}'s basis vault on ${chain} and keep the position open.`;
  if (c.includes('farm')) return `Deposit $${capital} into ${name}'s highest-TVL farm on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A second, category-specific weekly action, so the plan is not the same line twice. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return 'Borrow a small amount against the deposit once, then repay it, so the wallet shows both sides of the market.';
  if (c.includes('dex') || c.includes('yield')) return 'Swap a small amount through the pool once a week so the wallet shows trading activity as well as liquidity.';
  if (c.includes('bridge')) return 'Bridge a small amount back or to a second chain once a week so the wallet shows repeat use.';
  if (c.includes('perpetual') || c.includes('derivative')) return 'Open and close one small position each week, keeping the margin deposit in place.';
  if (c.includes('prediction')) return 'Settle one market position each week rather than leaving a single bet open.';
  if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Check the staking rewards page once a week and restake or claim only from the protocol's own link.";
  return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: `under $${gas} of gas for the first transaction on ${chain}`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p),
      cost: `about $${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Check whether ${p.name} runs a points program, and if it does, confirm your wallet's points on its own page once a week.`,
      cost: 'no fee to check',
      time: '5 minutes a week',
    },
    {
      text: `Before you withdraw, open the protocol's own rewards page and claim only from the link it publishes; never pay anyone to claim for you.`,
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

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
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
}

/** For each board row, the three live tokens in its category with the highest market cap. */
export function comparablesByRow(snapshot: Snapshot, board: BoardRow[]): Record<string, Comparable[]> {
  const liveByCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0 || p.category === null) continue;
    const list = liveByCategory.get(p.category) ?? [];
    list.push(p);
    liveByCategory.set(p.category, list);
  }
  for (const list of liveByCategory.values()) list.sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0));
  const out: Record<string, Comparable[]> = {};
  for (const row of board) {
    if (row.category === null) continue;
    const list = liveByCategory.get(row.category);
    if (!list || list.length === 0) continue;
    out[row.slug] = list.slice(0, 3).map((p) => ({
      slug: p.slug,
      name: p.name,
      mcap_usd: p.mcap_usd!,
      tvl_usd: p.tvl_usd,
      multiple: round4(p.mcap_usd! / p.tvl_usd),
    }));
  }
  return out;
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    watchlist: row.watchlist,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    value_if_launched_usd: row.model.value_if_launched_usd,
    range_lo_usd: row.model.range_lo_usd,
    range_hi_usd: row.model.range_hi_usd,
    fitted_multiple: row.model.fitted_multiple,
    category_offset: row.model.category_offset,
    odds_12m: row.model.odds_12m,
    odds_category_rate: row.model.odds_category_rate,
    verdict: row.economics.verdict,
    drop_usd: row.economics.drop_usd,
    gas_usd: row.economics.gas_usd,
    carry_usd: row.economics.carry_usd,
    net_usd: row.economics.net_usd,
    net_per_hour_usd: row.economics.net_per_hour_usd,
    hours: row.economics.hours,
    hold_days: row.economics.hold_days,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const verdict_counts = { FARM: 0, THIN: 0, SKIP: 0 };
  for (const r of board) verdict_counts[r.economics.verdict]++;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    validation: VALIDATION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    verdict_counts,
    rows: board.map(radarRow),
    live,
    comparables: comparablesByRow(snapshot, board),
  };
  return { board, radar };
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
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
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

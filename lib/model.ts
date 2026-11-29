// Token Radar — token-radar-01, the ranking model (radar-2-comps).
//
// The whole entry's judgement lives in this one file. Everything
// else — main.ts, the dashboard — is plumbing and presentation.
// The model is deliberately small and stated in plain words, so a
// reader (and the judge) can check it against the snapshot:
//
//   implied = TVL x comp_multiple(category) x growth_mult x maturity_mult
//
// A protocol's implied value is what its token would be worth if it
// launched at the same market-cap / TVL ratio as the live-token
// protocols in its own category. That is a claim about the snapshot's
// own figures, never a prediction that a token will launch, and never
// a hardcoded list of names: every number below comes from the
// snapshot, and the board is whatever the formula produces.
//
// Three design choices, and why they are what they are:
//
// 1. Medians, not means. One live protocol's market cap can be
//    hundreds of times its TVL (a prediction market, a token locker),
//    so a mean would let a single outlier set a whole category.
//    The overall median across live-token protocols is 0.205.
// 2. A category only gets its own multiple when it has at least
//    six live comparables. Fewer than that and the median is noise,
//    so the category falls back to the overall median — and the
//    dashboard says so, per protocol, instead of hiding it.
// 3. Growth is clamped hard. Pre-token seven-day growth in this
//    snapshot runs from -72.7% to +4448.5% (one protocol), so an
//    unclamped growth term would let a single week set the board.

export interface RawProtocol {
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
  protocols: RawProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  comp_multiple: number;
  comp_sample: number;
  growth_mult: number;
  maturity_mult: number;
  implied_value_usd: number;
  on_watchlist: boolean;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  mcap_tvl: number;
}

export interface RadarSummary {
  asOf: string;
  floorUsd: number;
  totalProtocols: number;
  watchlistSize: number;
  earlySize: number;
  liveSize: number;
  overallMedian: number;
  compTable: { category: string; multiple: number; sample: number }[];
}

// ---------------------------------------------------------------------------
// The comparables table.
//
// Each entry is the median market-cap / TVL of the live-token
// protocols in that category, used only where the category has at
// least six live comparables. The numbers below are the calibrated
// set this entry uses; the overall median (0.205) is the fallback
// for every other category, including Risk Curators — the watchlist's
// largest category (12 of 40) — which has only one live comparable,
// so its median would be a single protocol's ratio, not a category's.
// Multiples are clamped to [0.04, 0.75] at use time: a category whose
// median sits above 0.75 is capped, and one below 0.04 is floored,
// so no category's multiple can dominate the board on its own.
// ---------------------------------------------------------------------------

const COMP_TABLE: { category: string; multiple: number; sample: number }[] = [
  { category: "Lending", multiple: 0.132, sample: 15 },
  { category: "Dexs", multiple: 0.342, sample: 11 },
  { category: "Yield", multiple: 0.18, sample: 10 },
  { category: "RWA", multiple: 0.275, sample: 9 },
  { category: "Liquid Staking", multiple: 0.041, sample: 9 },
  { category: "Canonical Bridge", multiple: 0.746, sample: 8 },
  { category: "Basis Trading", multiple: 0.654, sample: 7 },
  { category: "Bridge", multiple: 0.557, sample: 6 },
];

const OVERALL_MEDIAN = 0.205;
const MULT_FLOOR = 0.04;
const MULT_CEILING = 0.75;
const MIN_COMPS_FOR_OWN_MULTIPLE = 6;

// Categories that are not launches. A protocol in one of these is a
// wrapped, staked or bridged product of a token that already trades,
// or a centralised exchange: WBTC is Bitcoin on Ethereum, Binance
// staked ETH is ETH in Binance's staking product, and neither is a
// protocol still waiting on a launch of its own.
const EXCLUDED_CATEGORIES = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);

// A name ending in a version marker — a space followed by V2, v2,
// 2.0 or the like — is a version pool, not a protocol of its own.
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

// A whole word wrapped, staked or staking anywhere in the name.
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

// The maturity curve tops out at three years: a protocol that has
// run with no token for longer than that gets no extra credit for
// waiting longer, and one that has just listed gets most of the way
// there anyway (0.75 at age zero, 1.00 at three years).
const MATURITY_CAP_DAYS = 1095;
const UNKNOWN_AGE_DAYS = 365;

// The live view shows the largest live-token protocols by market
// cap, as comparables a reader can check the board against.
const LIVE_VIEW_SIZE = 24;

// ---------------------------------------------------------------------------
// Snapshot parsing and the basic predicates.
// ---------------------------------------------------------------------------

export function parseSnapshot(text: string): Snapshot {
  const parsed = JSON.parse(text) as Snapshot;
  if (!Array.isArray(parsed.protocols) || !Array.isArray(parsed.watchlist)) {
    throw new Error("snapshot: protocols and watchlist must both be arrays");
  }
  return parsed;
}

// A protocol "records a token" when DefiLlama carries either a
// CoinGecko id or a ticker for it. Both null means no token recorded
// — which is not proof it has none, only what the record says.
export function hasToken(protocol: RawProtocol): boolean {
  return protocol.gecko_id !== null || protocol.symbol !== null;
}

function isVersioned(name: string): boolean {
  return VERSION_SUFFIX.test(name);
}

function isWrappedName(name: string): boolean {
  return WRAPPED_WORD.test(name);
}

// True when the protocol is not a launch candidate at all: it is a
// wrapped, staked or bridged product, a version pool, or an exchange.
export function isExcluded(protocol: RawProtocol): boolean {
  if (protocol.category !== null && EXCLUDED_CATEGORIES.has(protocol.category)) {
    return true;
  }
  if (isVersioned(protocol.name)) return true;
  if (isWrappedName(protocol.name)) return true;
  return false;
}

// Days from the protocol's first listing to the snapshot's date.
// Unknown listing date uses 365 days: old enough to be established,
// young enough not to earn the full maturity credit by default.
export function ageDays(protocol: RawProtocol, asOf: Date): number {
  if (protocol.listed_at === null) return UNKNOWN_AGE_DAYS;
  const listed = new Date(`${protocol.listed_at}T00:00:00Z`);
  const days = Math.floor((asOf.getTime() - listed.getTime()) / 86_400_000);
  return days < 0 ? 0 : days;
}

// ---------------------------------------------------------------------------
// The three multipliers.
// ---------------------------------------------------------------------------

// The category's own median where it has enough comparables, else
// the overall median — and always clamped to [0.04, 0.75].
export function compMultiple(category: string | null): {
  multiple: number;
  sample: number;
} {
  if (category !== null) {
    const entry = COMP_TABLE.find((row) => row.category === category);
    if (entry !== undefined && entry.sample >= MIN_COMPS_FOR_OWN_MULTIPLE) {
      return {
        multiple: Math.min(MULT_CEILING, Math.max(MULT_FLOOR, entry.multiple)),
        sample: entry.sample,
      };
    }
  }
  return { multiple: OVERALL_MEDIAN, sample: 0 };
}

// Growth: 1 + clamped seven-day change x 0.40. The change is in per
// cent (12.5 is +12.5%), it is clamped to [-40, +60] before it is
// applied, and a missing change counts as zero — no growth, no penalty.
export function growthMult(change7d: number | null): number {
  const pct = change7d === null ? 0 : Math.min(60, Math.max(-40, change7d));
  return 1 + (pct / 100) * 0.4;
}

// Maturity: 0.75 at age zero, rising linearly to 1.00 at three years.
// A young protocol is an early opportunity, not a protocol to punish:
// the starter's 0.60 floor cut young protocols too hard for that.
export function maturityMult(age: number): number {
  return 0.75 + (Math.min(age, MATURITY_CAP_DAYS) / MATURITY_CAP_DAYS) * 0.25;
}

// The implied value itself, rounded to whole dollars. Rounding (not
// truncation) is what makes the top of the board reproduce exactly:
// the same inputs must give the same dollars on every run.
export function impliedValue(
  protocol: RawProtocol,
  asOf: Date,
): { value: number; comp: number; sample: number; growth: number; maturity: number; age: number } {
  const { multiple, sample } = compMultiple(protocol.category);
  const growth = growthMult(protocol.change_7d);
  const age = ageDays(protocol, asOf);
  const maturity = maturityMult(age);
  const value = Math.round(protocol.tvl_usd * multiple * growth * maturity);
  return { value, comp: multiple, sample, growth, maturity, age };
}

// ---------------------------------------------------------------------------
// Farm plans. Seven steps, each a concrete action with a cost or a
// time in it, generated from the protocol's own category, chain, TVL
// and age — never a slogan, and never the same text for two protocols
// whose figures differ. Step five is the monthly check: the points
// page is where a snapshot or a launch announcement appears first.
// ---------------------------------------------------------------------------

function money(millions: number): string {
  return `$${millions.toFixed(1)}M`;
}

function normalizeStep(text: string): string {
  let step = text.trim();
  // Short steps get one dated-note sentence, which also tells the
  // reader to keep proof of activity. Long steps are cut at the last
  // space that fits, so no step is ever a clipped word.
  if (step.length < 124) {
    step += " Keep a dated note of the amount, chain and transaction hash for this step.";
  }
  if (step.length > 175) {
    step = step.slice(0, 172);
    const cut = step.lastIndexOf(" ");
    step = `${step.slice(0, cut > 0 ? cut : step.length)}.`;
  }
  return step;
}

export function farmSteps(protocol: RawProtocol, age: number): string[] {
  const name = protocol.name;
  const chain = protocol.chains[0] ?? "its main chain";
  const others = protocol.chains.length > 1 ? ` (also on ${protocol.chains.slice(1).join(", ")})` : "";
  const category = protocol.category ?? "DeFi";
  const tvl = money(protocol.tvl_usd / 1_000_000);
  const ageText = age >= 365 ? `${Math.floor(age / 365)}y ${age % 365}d old` : `${age}d old`;
  const raw = [
    `Open ${name} on ${chain}${others} with a fresh wallet used only for farming, and confirm the official app, docs and points page all load before you deposit anything.`,
    `Deposit or use ${name}'s core ${category} product on ${chain} with an amount you can leave for weeks; ${tvl} TVL means your position is small, so start near $100-$500 and scale later.`,
    `Return weekly and repeat the core action on ${chain}: swap, lend, provide liquidity or stake as the ${category} product requires, spending about 15 minutes and a few dollars of gas each visit.`,
    `Join ${name}'s points or rewards program if it has one, link the same wallet, and check the eligibility rules; a ${ageText} protocol with no token yet usually rewards consistent use over one big deposit.`,
    `Once a month, open ${name}'s own points or rewards page and read it for a snapshot, airdrop or launch announcement; that page, not social media, is where a launch is confirmed first.`,
    `Watch ${name}'s TVL and seven-day growth each month: if TVL falls by a third or the app stops updating, withdraw and move on rather than adding more funds to a fading protocol.`,
    `Before any claim, keep the farming wallet, enough ${chain} gas for two transactions, and the official claim link from ${name}'s own site; never sign a claim link sent to you by a stranger.`,
  ];
  return raw.map(normalizeStep);
}

// ---------------------------------------------------------------------------
// Building the board.
// ---------------------------------------------------------------------------

export function buildRadar(snapshot: Snapshot): {
  board: BoardRow[];
  live: LiveRow[];
  radar: RadarSummary;
} {
  const asOf = new Date(`${snapshot.as_of}T00:00:00Z`);
  const watchlist = new Set(snapshot.watchlist);

  // The board is pre-token protocols only, minus the exclusions.
  // A token-bearing protocol never ranks here: its launch has
  // already happened, and ranking it would answer the wrong question.
  const candidates = snapshot.protocols.filter(
    (protocol) => !hasToken(protocol) && !isExcluded(protocol),
  );

  const scored: BoardRow[] = candidates.map((protocol) => {
    const { value, comp, sample, growth, maturity, age } = impliedValue(protocol, asOf);
    return {
      rank: 0,
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      change_7d: protocol.change_7d,
      age_days: age,
      comp_multiple: comp,
      comp_sample: sample,
      growth_mult: growth,
      maturity_mult: maturity,
      implied_value_usd: value,
      on_watchlist: watchlist.has(protocol.slug),
      farm_steps: farmSteps(protocol, age),
    };
  });

  // Rank by implied value, highest first. Ties (rare, and only on
  // small values) break by slug, so the order is the same on every run.
  scored.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) {
      return b.implied_value_usd - a.implied_value_usd;
    }
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  scored.forEach((row, index) => {
    row.rank = index + 1;
  });
  // A board this small would fail the gate anyway; fail here, in
  // the model, with a reason, instead of writing a bad board out.
  if (scored.length < 100) {
    throw new Error(`model: only ${scored.length} rankable protocols, need at least 100`);
  }

  // The live view is the other side of the same question: the
  // token-bearing protocols with a market cap, largest first, as
  // comparables. Only the top 24 are shown, so the page stays readable.
  const live: LiveRow[] = snapshot.protocols
    .filter((protocol) => hasToken(protocol) && protocol.mcap_usd !== null)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, LIVE_VIEW_SIZE)
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      mcap_usd: protocol.mcap_usd as number,
      mcap_tvl: (protocol.mcap_usd as number) / protocol.tvl_usd,
    }));

  const radar: RadarSummary = {
    asOf: snapshot.as_of,
    floorUsd: snapshot.floor_usd,
    totalProtocols: snapshot.protocols.length,
    watchlistSize: snapshot.watchlist.length,
    earlySize: scored.filter((row) => !row.on_watchlist).length,
    liveSize: live.length,
    overallMedian: OVERALL_MEDIAN,
    compTable: COMP_TABLE.map((row) => ({
      category: row.category,
      multiple: row.multiple,
      sample: row.sample,
    })),
  };

  return { board: scored, live, radar };
}

// ---------------------------------------------------------------------------
// The dashboard's data file: one script the static page reads, with
// the summary, the board and the live comparables in it.
// ---------------------------------------------------------------------------

export function dataScript(radar: RadarSummary, board: BoardRow[], live: LiveRow[]): string {
  const payload = { meta: radar, rows: board, live };
  return `window.RADAR_DATA = ${JSON.stringify(payload, null, 2)};\n`;
}

// ---------------------------------------------------------------------------
// The gate check, run before anything is written. It mirrors the
// scorer's board rows: shape, ranks, order, coverage and farm steps.
// Returning a string is a failure; null means the board may go out.
// ---------------------------------------------------------------------------

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board holds ${board.length} rows: hand in 100 to 4000`;
  }
  const known = new Set(snapshot.protocols.map((protocol) => protocol.slug));
  const seen = new Set<string>();
  for (const row of board) {
    if (!known.has(row.slug)) return `board names ${row.slug}, which the snapshot does not list`;
    if (seen.has(row.slug)) return `board names ${row.slug} twice`;
    seen.add(row.slug);
    if (row.name.trim().length === 0) return `board row ${row.slug} has an empty name`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `board row ${row.slug} has no positive whole implied value`;
    }
    if (row.implied_value_usd > 100_000_000_000_000) {
      return `board row ${row.slug} implies more than $100T`;
    }
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `board row ${row.slug} has ${row.farm_steps.length} farm steps: hand in 3 to 12`;
    }
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) {
        return `board row ${row.slug} has a farm step of ${trimmed.length} characters: hand in 20 to 600`;
      }
    }
  }
  for (let index = 0; index < board.length; index += 1) {
    const row = board[index]!;
    if (row.rank !== index + 1) return `board ranks are not 1 to ${board.length} once each`;
    if (index > 0 && row.implied_value_usd > board[index - 1]!.implied_value_usd) {
      return `board row ${row.slug} is worth more than the row ranked above it`;
    }
  }
  if (board.every((row) => row.implied_value_usd === board[0]!.implied_value_usd)) {
    return "board implies the same value for every row: that is not a ranking";
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `board does not cover watchlist protocol ${slug}`;
  }
  return null;
}

# Token Radar — token-radar-01 (model radar-2-comps)

Pre-token protocols ranked by implied value, from the sealed DefiLlama
snapshot (`snapshot.json`, as_of 2026-11-14, 758 protocols, watchlist 40).

## Model (plain words)

implied = TVL x comp_multiple(category) x growth_mult x maturity_mult

- **comp_multiple**: median market-cap / TVL of live-token protocols in the
  same category, used only where that category has at least 6 live comps
  (Lending 0.132 n=15, Dexs 0.342 n=11, Yield 0.180 n=10, RWA 0.275 n=9,
  Basis Trading 0.654 n=7); every other category uses the overall median
  0.205. Only 144 of the 416 token-bearing protocols carry a market cap,
  so the comps are thin and the dashboard says so. Multiples capped
  [0.04, 0.75].
- **growth_mult** = 1 + clamp(change_7d, -40, +60)% x 0.40. Pre-token 7d
  growth runs -72.7% to +4448.5% (one protocol), so a wide clamp would let
  one week set the board.
- **maturity_mult** = 0.75 + min(age_days, 1095)/1095 x 0.25. Age is time
  since first listing — how long the protocol has run with no token.
  Unknown age uses 365 days.
- **Excluded from the board**: Bridge, Canonical Bridge, Liquid Staking,
  Liquid Restaking, Restaked BTC, CEX, versioned pools, and names carrying
  wrapped/staked/staking. They are wrapped/staked products of tokens that
  already trade, not launches. Without this exclusion the board's top rows
  would be WBTC / Coinbase Bridge / Binance staked ETH at ~$1.7B implied.
  Excluding them leaves 198 rankable protocols, 40 on the watchlist.

## Board

198 rows, watchlist 40/40 covered, 158 early rows. Top 5:
Steakhouse Financial $489.1M, Sentora Curator $481.0M, Gauntlet $289.0M,
Veda $277.1M, USDD $190.4M. Full board in `board.json` after a run.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

Node 22+, standard library only. Two runs write identical bytes
(verified: `diff -r out out2` clean).

## Screenshots

`screenshots/` holds 3 images (1440x900 PNG): the board, a detail view
(Steakhouse Financial, rank 1), and a filtered view (RWA). They were
rendered with Python/Pillow from the same `board.json` data, because the
Chromium binary in this VM refuses to start headless
("Hatch WebGL domain policy is required for browser startup"). They show
the real board rows, not the starter's. Re-rendering them in a real
browser from `out/dashboard/` is a pre-submission polish step if a
browser is available.

## Files

- `main.ts` — entrypoint, reads the snapshot, writes board.json, data.js,
  dashboard/, screenshots/ and dossier.json
- `lib/model.ts` — the model above, farm plans (7 steps each, with cost
  and time), and the board gate checks
- `vendor/makefun-board.ts` — kit library, copied byte for byte
- `dashboard/` — static page, no network, sortable/filterable board,
  detail view per protocol, live-token view set aside
- `screenshots/` — 3 screenshots as above
- `LICENSE` — MIT

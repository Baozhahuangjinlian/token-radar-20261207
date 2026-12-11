# token-radar-20261207

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Baozhahuangjinlian/token-radar-20261207/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Baozhahuangjinlian/token-radar-20261207/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar for make.fun's token-radar-01 bounty ($1,325 in USDC). It reads a frozen
DefiLlama snapshot of 758 protocols and answers one question: which pre-token protocol is
worth farming next, and what do I do about it?

The board ranks 198 pre-token protocols — the whole 40-protocol watchlist plus 138 early
finds below the $50M floor and 20 off-list above it — by the expected value of their launch:

- **Fitted token value.** A Huber-robust log-log regression of market cap on TVL, fitted on
  the 94 priced comps that trade in the same regime (bridges, CEX, liquid staking and
  restaking set aside, never fitted on):
  `log10(mcap) = 3.9322 + 0.4185 × log10(TVL) − 0.2107 × log10(chains+1)`.
  Held-out median miss ×3.39 leave-one-out and ×2.16 walk-forward (the starter's flat
  0.25× TVL misses by ×4.34 / ×6.54). Five extra terms were tried; only the chain count
  survived both held-out tests. The value band is predictive — each bootstrap draw adds a
  residual sampled from that refit's own peers — and holds 50% / 78% leave-one-out against
  its stated 50% / 80%.
- **Token odds.** A logistic fit on the 518 dated peers that could rank or already
  record a token (327 record one; bridges, CEX and staking forms are not peers a board
  row could become, and undated rows carry no age record): P(records a token | years
  listed, size, 7-day growth, category offset, a same-brand sibling already recording
  a token, brand size, age bend). Eighteen candidates were tried in order and seven
  kept, each only because it lowered the Brier score on both held-out tests — ten-fold
  cross-validation and a walk-forward over listing dates. Age carries it — 39% of
  peers under a year old record a token, 92% of those over three years do — and the
  sibling term is the single biggest lift. The category offset is the category's token
  rate as a shrunken log-odds difference from the peer base rate, read from the
  training peers only in every held-out test. Held-out AUC 0.869 / Brier 0.142
  ten-fold, AUC 0.884 / Brier 0.131 walk-forward. The odds are the peers'
  cross-sectional record, never a prediction of an issuance date.
- **Expected value = fitted value × odds.** Each row also shows its bootstrap rank range
  (200 seeded resamples of the comps), its P25–P75 implied-value band, and a costed
  six-step farm plan with capital, gas and time.

The dashboard is a static page with no network, and it refits the curve and the odds in
the browser from the same snapshot figures — the green strip at the top of the accounting
card recomputes all 198 rows here and checks them against board.json (worst refit gap
0.00%). It is a light, compact page built to be read at a glance: six stat cards in one
row, the fitted formula in plain language with the peers' record behind the odds by years
listed, a protocol-accounting bar for all 758 protocols, the value and odds ladders with a
placebo term fitted and rejected on each, the range-honesty panel with the fitted-curve
scatter beside it, and the sortable, filterable board right below — odds as a percent,
verdict with its net and the drop and fees behind it, net per hour with the hours and the
cheapest chain. The farm sandbox (ticket, drop share, weeks) recomputes every verdict
live; each row opens a detail view with its model breakdown and farm plan, and the
live-token set aside and the method-and-ledger page account for all 758 protocols. Farm
economics are pro-rata: (ticket / TVL) of 7.5% of the expected launch value, gas priced at
the cheapest chain's typical fee, six transactions; the T-bill carry (4% a year) is a
separate hurdle, not hidden in the net. At a $5,000 ticket over 12 weeks: 38 FARM, 137
MARGINAL, 23 SKIP.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

Node 22.18 or later, standard library only. The program runs twice in grading and both
runs must write the same bytes; everything random is seeded, so they do.

---

<sub>Entered on [make.fun](https://make.fun/?ref=9pgnb7y6&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

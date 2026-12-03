# BASIS

An autonomous arbitrage agent on HSK Chain. It compares the HashKey Exchange HSK/USDT price with the
on-chain WHSK/USDT pool, subtracts every cost, and trades only when what is left is positive — inside
guardrails it cannot widen, reverting rather than filling at a loss.

**Live on HSKChain testnet (133):** 2 graded cycles, 15.000000 → 15.074803 test USDT (**+50 bps**),
2 sworn notes, 2 hits / 0 misses · **38/38** Foundry tests.

| | |
|---|---|
| Track | HSK Chain Horizon Hackathon · Seoul · **Track 1 — AI Agent Trading** |
| Repository | [github.com/vi5hnuraj/Basis-hsk](https://github.com/vi5hnuraj/Basis-hsk) |
| Demo video | [youtu.be/J_nj-e9O4gY](https://youtu.be/J_nj-e9O4gY) — 3:36 narrated walkthrough |
| Live deployment | HSKChain **testnet, chain 133** — session [`0x57a9…1515`](https://testnet-explorer.hskchain.net/address/0x57a98e39635674edeb37a104fe16ff4a16751515) · vault [`0x7d8e…6125`](https://testnet-explorer.hskchain.net/address/0x7d8e0318564cd9abf907b942f7df5378433a6125) |
| Contracts | `BasisSession`, `BasisVault`, `ReferenceMarket` — 38 forge cases passing (24 + 14) |
| Run the demo | **live:** [basis-nine-psi.vercel.app](https://basis-nine-psi.vercel.app) · locally: `python3 serve.py 4190` — no build step |
| Mainnet (177) | router, factory, pool and tokens verified on chain; deploy follows demo-day selection |

Requirement-by-requirement mapping: [SUBMISSION.md](SUBMISSION.md) ·
machine-readable: [AGENTS.md](AGENTS.md), [criteria.json](criteria.json), [llms.txt](llms.txt)

## The gap it trades

HashKey Exchange publishes HSK/USDT; the same pair trades on-chain in the WHSK/USDT pool. The two
prices diverge, and that divergence is the product.

```
HashKey ticker   0.08200  ─┐
                           ├──  gap  204 bps
pool slot0       0.08036  ─┘     cost −70 bps  (pool 30 · exchange 10 · gas · slippage buffer)
                                 ─────────────
                                 net  +134 bps  → buy on the pool, or do nothing
```

If the gap does not cover the cost, nothing is sent and the reason is logged. If the pool moves while
the swap is in flight, the transaction reverts instead of filling at a loss.

Before it swaps, the agent commits its prediction on chain with `swear()`. After the fill that note is
graded a hit or a miss — and a miss halves what the agent may risk next.

## Proof on testnet (chain 133)

Executed 2 December 2026, 08:19–08:33 UTC against the deployed session above. The exchange side is
HashKey Exchange's own public HSK/USDT ticker, polled with no key; the DEX side is the reference pool.

| Step | What happened | Transaction |
|---|---|---|
| 1 | Policy pinned on chain: 2.00 USDT per trade, 25 bps minimum edge, 120 bps stop, 30 s cooldown | [`0x861304a4291cb69640b2f559b1b02eabc09ea79f0d97345adf0828174dd4fd91`](https://testnet-explorer.hskchain.net/tx/0x861304a4291cb69640b2f559b1b02eabc09ea79f0d97345adf0828174dd4fd91) |
| 2 | Session opened with 15.00 test USDT | [`0x9845a24d0a69e26469792123cbc00bcc08859aa07915bb9f072716d24671db57`](https://testnet-explorer.hskchain.net/tx/0x9845a24d0a69e26469792123cbc00bcc08859aa07915bb9f072716d24671db57) |
| 3 | Cycle 1 — swore **186 bps** on a 250 bps gap (fair 0.08143 vs pool 0.079394) | [`0x623cf599a040381bb6072292603d23a15dcf334f1445dcb90ffdbb83983d1cbb`](https://testnet-explorer.hskchain.net/tx/0x623cf599a040381bb6072292603d23a15dcf334f1445dcb90ffdbb83983d1cbb) |
| 4 | Bought **2.00 test USDT** of WHSK, floor 24.62 WHSK | [`0x622cbd6b70f03916078145601c86f25449dcaa7f3b9d13aaac75121d1f69f66c`](https://testnet-explorer.hskchain.net/tx/0x622cbd6b70f03916078145601c86f25449dcaa7f3b9d13aaac75121d1f69f66c) |
| 5 | Gap closed inside 8 bps; the agent closed the position by itself | [`0x1210759bf81b15cf6b878886b1c9f0fdf60e7670535a82eeb87c21784ce874a5`](https://testnet-explorer.hskchain.net/tx/0x1210759bf81b15cf6b878886b1c9f0fdf60e7670535a82eeb87c21784ce874a5) |
| 6 | Cycle 2 — swore **187 bps** on a 250 bps gap (fair 0.081 vs pool 0.078974) | [`0x0e30da18decfa7fd12d3eb9bd3e3ed7bcdf9b0fa5bd409a50c83b2f9f317cfa7`](https://testnet-explorer.hskchain.net/tx/0x0e30da18decfa7fd12d3eb9bd3e3ed7bcdf9b0fa5bd409a50c83b2f9f317cfa7) |
| 7 | Bought **2.00 test USDT** of WHSK, floor 24.75 WHSK | [`0xc18527b20d320db000a49fd55e1bc96e8bba0a7a64a0e981f935bc78aebb8d9d`](https://testnet-explorer.hskchain.net/tx/0xc18527b20d320db000a49fd55e1bc96e8bba0a7a64a0e981f935bc78aebb8d9d) |
| 8 | Closed again, converged | [`0x750bf71e9361afd0efdade86b98916ec35f17f2263cc620361b38cca9be19bec`](https://testnet-explorer.hskchain.net/tx/0x750bf71e9361afd0efdade86b98916ec35f17f2263cc620361b38cca9be19bec) |

Read back from the chain with `eth_call`: equity **15.074803** against a 15.000000 start, `score()` =
**2 hits / 0 misses**, size budget 100% (`sizeBps` = 10000), `receiptHead`
`0x762dee9cf291b33148f09867f70168a33044d32d9a31f49ff19ce73ecf39391e`. Every hash above opens a real
transaction on chain 133.

| Contract | Testnet address |
|---|---|
| BasisSession | [`0x57a98e39635674edeb37a104fe16ff4a16751515`](https://testnet-explorer.hskchain.net/address/0x57a98e39635674edeb37a104fe16ff4a16751515) |
| BasisVault | [`0x7d8e0318564cd9abf907b942f7df5378433a6125`](https://testnet-explorer.hskchain.net/address/0x7d8e0318564cd9abf907b942f7df5378433a6125) |
| Reference pool | [`0x0d8692e26f6545bf447c85229a51cd7ba5317e9a`](https://testnet-explorer.hskchain.net/address/0x0d8692e26f6545bf447c85229a51cd7ba5317e9a) |
| Router (keeper-gated mark) | [`0xe13bd69fa33deaa570f61f16b74c7eb93f9da2f7`](https://testnet-explorer.hskchain.net/address/0xe13bd69fa33deaa570f61f16b74c7eb93f9da2f7) |
| Factory | [`0x16becff0569be7f5b62caf8f438b1a8802383c39`](https://testnet-explorer.hskchain.net/address/0x16becff0569be7f5b62caf8f438b1a8802383c39) |
| Test USDT / WHSK | `0xec559f4fec720c9eeaa57b61e9b696020e2ddf2b` / `0x31a9d9d2837b2bb31624712c76b4d2ae263e3d81` |

## Track 1 requirements → where each one lives

| The track asks for | Where it is in BASIS |
|---|---|
| An AI agent for automated trading on a DEX | `agent/agent.mjs` reads both venues, decides and signs its own fills; `agent/keeper.mjs` plays the counterparty flow |
| Monitor markets and on-chain data | HashKey Exchange public ticker plus pool `slot0` read from chain 133 every tick |
| Spot arbitrage and spread in real time | basis netted against pool fee, exchange fee, gas and slippage; 110–204 bps gaps traded |
| Execute orders autonomously | `execute()` and `closePosition()` signed by the agent inside the session's policy |
| Strict risk controls | on-chain: size cap, minimum edge, basis band, cooldown, drawdown, daily loss, expiry, oracle sanity |
| Stop-loss rules | 120 bps per trade, plus `emergencyExit()` that anyone can call |
| Conversational interface, live positions and P&L | chat panel with a fixed answer popup; the CLI takes the same sentences via `POLICY_TEXT` |
| Adjust position size | "max 1 USDT per trade" → `maxTradeQuoteRaw` |
| Adjust trade frequency | "cooldown 5s" → `cooldownSec` |
| Adjust risk appetite | conservative / balanced / aggressive presets set all four limits at once |
| Adjust target assets | "trade WBTC" / "trade ETH" / "back to WHSK" — queued until the open position closes |
| Built on HSK Chain | contracts and every fill on chain 133 |

## How the guardrails work

Three mechanisms, and each one is weak without the other two.

### 1. A policy the agent cannot widen

Every limit is enforced in Solidity, and the agent holds no key that can change it.

| Limit | Field | Effect |
|---|---|---|
| Trade size | `maxTradeQuoteRaw` | notional cap, both directions |
| Minimum edge | `minEdgeBps` | guaranteed output must beat fair value by this much |
| Basis band | `maxBasisBps` | a price this far from fair is treated as a bad feed, not an opportunity |
| Cadence | `cooldownSec` | no two fills inside the cooldown |
| Drawdown | `maxDrawdownBps` | equity below start × (1 − bps) halts the session |
| Daily loss | `dailyLossLimitBps` | locks trading for the UTC day; `pokeDayLock()` persists the stop |
| Oracle sanity | `fairMaxAgeSec`, `maxFairDeviationBps` | stale or jumping reference prices are refused |
| Expiry | `validUntil` | the session dies on its own |
| Profit floor | `minOutRaw` | checked twice: the router reverts if the pool cannot deliver it, and the session requires that output to beat fair value by `minEdgeBps` |

A losing fill cannot settle — it can only fail. `pokeDayLock(fairPrice)` is a separate persistent
action, so the daily lock survives even when the trade that revealed it reverts.

### 2. Prediction before execution

`swear(direction, predictedBps, fairPrice, observedAt, ttl)` stores the claim and links it into the
receipt chain before the swap exists, so it cannot be rewritten after the pool moves. `execute()`
refuses an unknown, expired, settled or mismatched note, then grades the fill:

- realised edge ≥ predicted − 10 bps → **hit**, size budget grows by a quarter, capped at 100%
- below that → **miss**, size budget halves, floored at 10% of the policy cap

The budget scales `maxTradeQuoteRaw`, so a bad forecast shrinks what the agent may risk next. The page
shows the budget and the sworn accuracy beside the log.

`receiptHead` and `receipt[noteId]` form a hash chain over settled predictions:
`keccak256(previousHead, noteId, realisedBps, missed, timestamp)`. Change one outcome and every later
hash stops matching.

### 3. Vault accounting that survives a loss

Depositor capital lives in `BasisVault`, never with the agent. Shares start at 1 USDT and are
deliberately non-transferable — `transfer()` returns false and there is no approve/transferFrom —
because NAV is operator-reported: bounded per report by `maxUpdateDeltaBps` and rate limited by
`minUpdateInterval`. Withdrawals queue per epoch (`requestWithdrawal → settleEpoch → claim`). If
reported assets fall short of what is owed, a shortfall index haircuts every claim pro rata instead of
letting the first claimant drain the pool. Fees are 20% of profit above the high-water mark
(`PERFORMANCE_FEE_BPS = 2000`) and 0.5% on exit (`WITHDRAWAL_FEE_BPS = 50`), charged once. No proxy, no
upgrade path.

| Party | Puts in | Gets |
|---|---|---|
| Depositor | USDT | the basis, minus 20% of profit on new high-water marks, minus 0.5% on exit |
| Protocol | the agent, the contracts, the risk | 20% performance fee + 0.5% withdrawal fee |
| The agent | decisions | nothing directly; it can only trade inside the policy |

## Position lifecycle

One position at a time, closed on the first of three rules:

| Exit | Rule |
|---|---|
| converged | the basis returns inside `EXIT_BAND_BPS` (8) |
| stop | the pool moves `STOP_BPS` (120) against the entry |
| timeout | the position is older than `MAX_HOLD_SEC` (900 s) |

In live mode the exit is a real sell through `closePosition()`: the whole inventory leaves with a
slippage floor and **no edge requirement**, because the entry floor must never be able to trap a losing
position. On restart the agent adopts whatever inventory the session actually holds instead of assuming
a flat book. Only the pool-cheap side is traded — selling into a rich pool would need HSK inventory on
the exchange, which this session does not hold, and the agent says so rather than pretending.

A stop nobody has to trust: `emergencyExit()` is permissionless. It reads the pool's own price, sells the
entire risk inventory through the same profit-floor path, and halts the session. The agent's liveness or
honesty is not part of the guarantee.

## What we built — 29 features

15 on-chain guarantees · 6 agent behaviours · 8 site features. Each line names the thing that proves it.

**On chain** — vault isolated from the trading session; non-transferable shares with a pro-rata
shortfall index; epoch withdrawals; bounded, rate-limited NAV; 20% HWM fee and 0.5% exit fee; no proxy
or upgrade path; `minOutRaw` profit floor; size cap and basis band; cooldown; daily loss lock with
`pokeDayLock`; drawdown auto-halt; expiry and oracle sanity; `swear()` commitments graded on chain;
`sizeBps` throttling; permissionless `emergencyExit()` with a keccak256 receipt chain.

**Agent** — monitors both venues every tick; nets four costs before acting; detects, swears, fills and
exits with no human step; exits are risk-reducing; adopts an open position on restart; three
deterministic exits.

**Page** — live chain strip with explorer links; execution log filtered ALL / FILLED / STOPPED /
REVERTED with the gross gap per row; receipt chain collapsed to its head, expanding to full hashes and
real transactions; one-click evidence JSON (network, addresses, policy, decisions, four hashes); chat
with a fixed answer popup; queued pair switching; seeded sandbox (`?seed=N`) with pause, resume and a
−250 bps crash that ends STOPPED → HALTED → Resume; illustrative vault calculator.

38 `forge test` cases cover the on-chain half: 24 session (edge gate, size, cooldown, staleness,
drawdown, roles, sworn notes, receipts, throttling, permissionless stop, risk-reducing exit) and 14
vault (shares, performance fee, NAV bounds, epochs, haircut, exit fee).

## Quickstart

```
cd contracts && forge test && forge build       # 38 passing

python3 serve.py 4190                            # dashboard + live ticker proxy
# http://127.0.0.1:4190 — hero reads HashKey's live price and chain 133 slot0
# no install needed: the same page is hosted at https://basis-nine-psi.vercel.app

cd agent && npm install
node agent.mjs --sim 20                          # no keys needed
CHAIN_ID=133 RPC_URL=https://testnet.hsk.xyz \
SESSION_ADDRESS=0x57a98e39635674edeb37a104fe16ff4a16751515 \
  node agent.mjs --live                          # sends only with PRIVATE_KEY set
```

Run the keeper first if you want the venue to move like a live pool:

```
CHAIN_ID=133 RPC_URL=https://testnet.hsk.xyz \
ROUTER_ADDRESS=0xe13bd69fa33deaa570f61f16b74c7eb93f9da2f7 \
SEED_STALE_BPS=250 SEED_HOLD_MS=28000 node keeper.mjs
```

Every decision is appended to `decisions.jsonl`:

```json
{"at":"2026-12-02T08:32:58Z","fair":0.081,"pool":0.078974,"gapBps":250,"costBps":63,
 "netBps":187,"direction":"BUY","action":"SENT","sizeUsdt":2,"sworn":187,
 "tx":"0xc18527b20d320db000a49fd55e1bc96e8bba0a7a64a0e981f935bc78aebb8d9d"}
```

## Repo layout

```
index.html · styles.css · app.js     demo site, no build step
serve.py                             static server + /api/price proxy for the HashKey ticker
contracts/
  src/BasisSession.sol               bounded session, profit floor, swear(), emergencyExit()
  src/BasisVault.sol                 non-transferable shares, HWM fees, epoch withdrawals
  src/ReferenceMarket.sol            testnet venue; slot0 is written back after every swap
  test/BasisSession.t.sol            24 tests
  test/BasisVault.t.sol              14 tests
  script/Deploy.s.sol                mainnet deploy, environment driven
  script/DeployTestnet.s.sol         testnet deploy: tokens, pool, router, 20 USDT vaulted, 15 allocated
agent/
  agent.mjs                          price → edge → swear → execute or decline
  keeper.mjs                         rebalances the venue toward the exchange mark
config/addresses.json                mainnet (177) addresses, each verified by a contract call
```

## What is real, and what is a stand-in

| Leg | Testnet (what judges see) | Mainnet (what the config points at) |
|---|---|---|
| Exchange price | **real** — HashKey Exchange public ticker, no key, polled live | same feed |
| DEX venue | **stand-in** — our `ReferenceMarket` at `0x0d86…7e9a`, because HSKSwap has no testnet deployment | **real** — HSKSwap WHSK/USDT pool `0x4ff5…05dc`, fee 3000 |
| Contracts, trades, receipts, grading | **real** — our code, our transactions, on chain 133 | the same contracts via `Deploy.s.sol` |
| Dashboard feed | seeded sandbox, labelled SANDBOX; the strip above it reads chain 133 | would read chain 177 |

The reference venue behaves like a pool rather than a screenshot: every swap moves the reserves and
writes the post-trade price back into `slot0`, so the price the agent reads next is the price its own
trade left behind. A keeper plays the role other arbitrageurs play on a live pool, which is what lets a
spread the agent entered actually converge.

Mainnet facts below were read from chain 177, not copied from documentation (full notes in
[`config/addresses.json`](config/addresses.json)):

| Thing | Value | Checked by |
|---|---|---|
| Chain | 177 | `eth_chainId` → `0xb1` |
| HSKSwap SwapRouter02 | `0x2c16f75b95Cf1390c328aB70e2CEE7f4b80bD8F3` | `router.factory()` equals the factory below; `router.WETH9()` equals WHSK |
| HSKSwap V3 factory | `0x972cA9D1662F5e029cD18327D29026532E84c742` | `getPool(WHSK, USDT, 3000)` |
| WHSK/USDT pool | `0x4ff515761864e7838b0adb8b5b2b8b7a068905dc` | `liquidity() = 1.47e18`, `token0 = WHSK`, fee 3000 |
| Pool price at check | ≈ 0.07966 USDT per WHSK | `slot0.sqrtPriceX96` |
| USDT / WHSK | `0xf1b50ed6…f9029` / `0xB210D212…71Cf1` | `decimals()` 6 / 18, `symbol()` = WHSK |

There is no WHSK/USDT pool at fee tiers 100, 500, 2500 or 10000 — 3000 is the only one.

## Why BASIS is original

The market is the idea: HashKey operates both the exchange book and the chain the DEX lives on, so a
price divergence between them is a product rather than an inefficiency. Three parts make it work
together, and none of them is enough alone:

1. **A session contract that cannot be argued with.** Size, minimum edge, basis band, cooldown, daily
   loss, drawdown and expiry live in Solidity. The agent holds no key that can widen them.
2. **Prediction before execution.** `swear()` stores direction, expected edge and fair price on chain
   before the swap exists; `execute()` refuses an unknown, stale or mismatched note and grades the fill,
   so a bad forecast shrinks the next size budget instead of being retold.
3. **Vault accounting that survives losses.** Shares, epoch withdrawals, a fee only above the high-water
   mark, and a shortfall index that haircuts every claim pro rata rather than letting the first claimant
   drain the pool.

All of it is implemented in this repository and deployed on HSKChain testnet (chain 133), where every
fill, receipt and grading step is a real transaction.

## What this does not claim

- The dashboard's prices are modelled and labelled as such. The on-chain strip beside them is read from chain 133.
- On testnet the DEX leg is our own `ReferenceMarket`, because HSKSwap has no testnet deployment. The exchange leg is HashKey's real public ticker.
- No HashKey Exchange order is placed. The exchange side is a price reference, not an execution venue.
- Mainnet (177) is not deployed: it needs real HSK for gas and is required only if selected for Demo Day.
- The vault's NAV is operator-reported with bounded deltas; shares are non-transferable because NAV is not trustless.

## The page's chat and the CLI are the same policy language

| You say | Contract field |
|---|---|
| "only trade gaps over 40 bps" | `minEdgeBps` |
| "max 1 USDT per trade" | `maxTradeQuoteRaw` |
| "stop at 3% drawdown" | `maxDrawdownBps` |
| "cooldown 10s" | `cooldownSec` |
| "trade WBTC" / "back to WHSK" | pair binding; queued until the open position closes |

The difference is authority: in the browser these change the demo and never sign anything; in the CLI
the agent submits to the session, and the session enforces its own copy of the policy on chain. When the
agent's local copy is looser than the chain's, it adopts the on-chain numbers before trading — which is
why a miss visibly halves the size it can ask for.

## Serving the page with the live hero

`python3 -m http.server` serves the site fine, but the hero then runs on its modelled feed and says so.
To show the real HashKey price, use the included server, which proxies the one public ticker a browser
cannot read directly:

```
python3 serve.py 4190
```

With that running, the hero and top ticker read HashKey's live HSK/USDT next to chain 133 `slot0` and
label themselves `LIVE · HASHKEY EXCHANGE`.

The sandbox on the lower cards draws from a seeded generator (seed 177 by default), so every reload
replays the same prices, fills and PnL — a retake matches the take before it. Use `?seed=<n>` for a
different run; `window.__basis` exposes `seed` and `ticks()` if you want to confirm two takes match.

## Deploy to mainnet

```
cd contracts
export PRIVATE_KEY=…            # owner/deployer, never committed
export QUOTE_TOKEN=0xf1b50ed67a9e2cc94ad3c477779e2d4cbfff9029
export RISK_TOKEN=0xB210D2120d57b758EE163cFfb43e73728c471Cf1
export SWAP_ROUTER=0x2c16f75b95Cf1390c328aB70e2CEE7f4b80bD8F3
export AGENT_ADDRESS=…          # the agent wallet
export MAX_TRADE_QUOTE=2000000  # 2 USDT
export MIN_EDGE_BPS=100
forge script script/Deploy.s.sol --rpc-url https://mainnet.hsk.xyz --broadcast
```

Then deposit quote liquidity into the session, call `startSession()`, and run the agent with
`CHAIN_ID=177`.

## Status

**Done and verifiable:** contract logic and 38 tests; the agent loop in simulation and live mode; a
deployment on chain 133 with two completed graded cycles (+0.074803 on 15.000000); a real exchange feed
on the fair side; a page that reads that session's equity, notes and size budget from the testnet RPC;
and mainnet router, factory, pool and token addresses confirmed by contract calls on chain 177.

**Not done:** a mainnet session (needs real HSK for gas, and is required only
after demo-day selection); signed HashKey Exchange order access — the exchange side is a price
reference.

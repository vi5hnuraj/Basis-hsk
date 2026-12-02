# BASIS

An AI agent that trades the price gap between **HashKey Exchange** and **HSKSwap**, and refuses any fill that would not be profitable.

**HSK Chain Horizon Hackathon · Seoul · Track 1 — AI Agent Trading**

| | |
|---|---|
| Submission repo | https://github.com/vi5hnuraj/Basis-hsk |
| Demo video | _link added after recording_ |
| Live deployment | HSKChain **Testnet, chain 133** — session `0x57a9…1515`, vault `0x7d8e…6125` |
| Contracts | `BasisSession`, `BasisVault`, `ReferenceMarket` — 38 `forge test` cases passing |
| Demo page | `basis/.deploy-clean` — no build step, `python3 serve.py 4190` |
| Mainnet | config and deploy script ready; deployment follows demo-day selection (winner rule) |

Full requirement-by-requirement mapping: **[SUBMISSION.md](SUBMISSION.md)** · machine-readable: **[AGENTS.md](AGENTS.md)**, **[criteria.json](criteria.json)**, **[llms.txt](llms.txt)**.

---

## Track 1 requirements, and where each one lives

| The track asks for | Where it is in BASIS |
|---|---|
| An AI agent for automated trading on a DEX | `agent/agent.mjs` — reads both venues, decides, executes; `agent/keeper.mjs` plays the counterparty flow |
| Monitor markets and on-chain data | HashKey Exchange public ticker (fair side) + pool `slot0` read from chain 133 every tick |
| Spot arbitrage / spread opportunities in real time | basis between exchange mark and pool price, netted against pool fee, exchange fee, gas and slippage |
| Execute orders autonomously | `execute()` / `closePosition()` signed by the agent wallet inside the session's policy |
| Strict risk controls | on-chain: size cap, min edge, basis band, cooldown, drawdown, daily loss, expiry, oracle staleness |
| Stop-loss rules | per-trade stop at 120 bps, permissionless `emergencyExit()` anyone can call |
| Conversational interface, live positions and P&L | chat panel + answer popup (`PnL`, `position`, `accuracy`); CLI accepts the same sentences via `POLICY_TEXT` |
| Adjust position size | “max 1 USDT per trade” → `maxTradeQuoteRaw` |
| Adjust trade frequency | “cooldown 5s” → `cooldownSec` |
| Adjust risk appetite | presets: conservative / balanced / aggressive (all four limits at once) |
| Adjust target assets | “trade WBTC” / “trade ETH” / “back to WHSK” — queues until the open position closes |
| Built on HSK Chain | contracts and every fill on chain 133, addresses below |

---

## What we built

Twenty-nine features, all implemented here — 15 on-chain guarantees, 6 agent behaviours and 8 things
the page can do. Nothing on this list needs a trusted operator to hold.

### 15 on-chain guarantees — `BasisSession.sol` · `BasisVault.sol`

1. The vault is a separate contract from the trading session, so depositor capital is never held by the agent.
2. Shares are non-transferable (`transfer()` returns false, and there is no approve/transferFrom), and a loss is shared through the shortfall index instead of being won by whoever claims first.
3. Withdrawals are queued per epoch (`requestWithdrawal` → `settleEpoch` → `claim`), so a large exit cannot pull liquidity out mid-trade.
4. NAV is operator-reported but bounded per report by `maxUpdateDeltaBps` and rate limited by `minUpdateInterval`.
5. The performance fee is 20% (`PERFORMANCE_FEE_BPS = 2000`) and only on profit above the high-water mark; the exit fee is 0.5% (`WITHDRAWAL_FEE_BPS = 50`), charged once.
6. There is no proxy and no upgrade path — the contracts cannot be swapped underneath a depositor.
7. Every fill carries an on-chain profit floor (`minOutRaw`): the router reverts if the pool cannot deliver it, and the contract independently requires that output to beat fair value by `minEdgeBps`.
8. A hard per-trade size cap (`maxTradeQuoteRaw`) and a basis band (`maxBasisBps`) that treats an impossible price as a bad feed.
9. `cooldownSec` enforces a minimum gap between fills.
10. A daily loss limit locks trading for the UTC day; `pokeDayLock(fairPrice)` makes that lock survive even when the trade that revealed it reverts.
11. Equity below `start × (1 − maxDrawdownBps)` halts the session on its own.
12. `validUntil` ends the session, and `fairMaxAgeSec` / `maxFairDeviationBps` refuse a stale or jumping reference price.
13. `swear()` stores direction, expected edge and fair price before the swap exists; `_settleNote()` grades the fill on chain.
14. `sizeBps` throttles the next trade: a miss halves the budget, a hit restores a quarter of it, floored at 10% of the policy cap.
15. `emergencyExit()` is permissionless — any address can force the stop once the pool breaks `stopBps` — and `receiptHead`/`receipt[]` hash-chain every settled decision with keccak256.

### 6 agent behaviours — `agent/agent.mjs`

16. Watches both venues every tick: HashKey Exchange's public HSK/USDT ticker and the pool price read from chain 133.
17. Nets the gap against pool fee, exchange fee, gas and a slippage buffer, and declines when what is left is not positive.
18. Runs the whole lifecycle without a human step: detect → `swear()` → fill → hold → exit.
19. Exits are risk-reducing: the closing sell needs a slippage floor but no edge requirement, so the entry floor can never trap a losing position.
20. Adopts an open position from the chain on restart instead of assuming it is flat.
21. Three deterministic exits: converged (basis back inside `EXIT_BAND_BPS`, 8), stop (`STOP_BPS`, 120 against entry), timeout (`MAX_HOLD_SEC`, 900).

### 8 things the page does — `index.html` · `app.js`

22. The on-chain strip reads the deployed session — equity, sworn notes, hit/miss ratio, active size cap — and links straight to the explorer.
23. The execution log filters by ALL / FILLED / STOPPED / REVERTED, and each row shows the gross gap rather than netting on fills.
24. The receipt chain collapses to its head and opens as a popup: every receipt expands to its full hash and its previous link, with the real settled testnet transactions at the bottom.
25. One click downloads the evidence JSON — network, contract addresses, policy, decisions and the four transaction hashes — so nothing has to be taken on trust.
26. The chat adjusts size, cooldown, risk appetite and target asset, and answers open in a fixed popup so the page never reflows under a retake.
27. A market switch while a position is open is queued and applied when that position closes.
28. The sandbox is seeded, so every reload replays the same run (`?seed=n` for another), with Pause/Resume and a simulated −250 bps crash that ends in STOPPED → HALTED → Resume.
29. An illustrative vault calculator: deposit → gross basis → protocol fee → your net.

38 `forge test` cases cover the on-chain half of this list (24 session, 14 vault).

## What this does not claim

- The dashboard's prices are **modelled** and labelled as such; the on-chain strip above it is read from chain 133.
- On testnet the DEX leg is our own `ReferenceMarket` because HSKSwap has no testnet deployment. The exchange leg is HashKey's real public ticker.
- No HashKey Exchange order is placed — the exchange side is a price reference, not an execution venue.
- Mainnet (chain 177) is not deployed yet: it needs real HSK for gas and is required only if selected for Demo Day.

---

## Live mainnet facts (verified, not assumed)

| Thing | Value | How it was checked |
|---|---|---|
| Chain | 177 | `eth_chainId` → `0xb1` |
| HSKSwap SwapRouter02 | `0x2c16f75b95Cf1390c328aB70e2CEE7f4b80bD8F3` | `router.factory()` returns the factory below, `router.WETH9()` returns WHSK |
| HSKSwap V3 factory | `0x972cA9D1662F5e029cD18327D29026532E84c742` | `getPool(WHSK, USDT, 3000)` |
| WHSK/USDT pool | `0x4ff515761864e7838b0adb8b5b2b8b7a068905dc` | live `liquidity()` = 1.47e18, `token0` = WHSK, fee 3000 |
| Pool price at check | ≈ **0.07966** USDT per WHSK | `slot0.sqrtPriceX96` |
| USDT / WHSK | `0xf1b50ed6…f9029` / `0xB210D212…71Cf1` | `decimals()` = 6 / 18, `symbol()` = WHSK |

Full list and verification notes: `config/addresses.json`. No pool exists at 100, 500, 2500 or 10000 — **3000 is the only WHSK/USDT fee tier**.

## The trade

HSK trades in two places its own operator runs: the exchange order book and the WHSK/USDT pool on HSKSwap. Their prices diverge. BASIS reads both, subtracts the pool fee, the exchange fee, gas and a slippage buffer, and only trades when what is left is positive.

```
exchange mark 0.0800   pool 0.0792   gap +101 bps
                                     cost  −70 bps
                                     net   +31 bps  → buy on the pool
```

If the gap does not cover the cost, nothing is sent. If the pool moves while the swap is in flight, the contract reverts instead of filling at a loss.

## Repo layout

```
repo root
├── index.html · styles.css · app.js     the demo site (no build step)
├── contracts/                           Foundry project, solc 0.8.30
│   ├── src/BasisSession.sol             bounded session + profit floor
│   ├── src/BasisVault.sol               depositor vault, fees, epochs
│   ├── test/BasisSession.t.sol          24 tests
│   ├── test/BasisVault.t.sol            14 tests
│   ├── test/Mocks.sol                   ERC20 + constant-product router mocks
│   └── script/Deploy.s.sol              environment-driven deploy
└── agent/
    ├── agent.mjs                        price → edge → execute or decline
    └── package.json                     viem only
```

## Who pays, who earns

| Party | Puts in | Gets |
|---|---|---|
| Depositor | USDT | the basis minus 20% of profit on new high-water marks, minus 0.5% on exit |
| Protocol | the agent, the contracts, the risk | 20% performance fee + 0.5% withdrawal fee |
| The agent | decisions | nothing directly; it can only trade inside the policy |

`BasisVault`: shares start at 1 USDT, NAV is
operator-reported but bounded to `maxUpdateDeltaBps` per report and rate limited;
withdrawals are queued per epoch; if reported assets fall short of what is owed,
a shortfall index haircuts every claim pro rata instead of letting the first
claimant drain the pool. Shares are deliberately non-transferable, because NAV
is not trustless.

## Run the site

```bash
python3 -m http.server 4188 --bind 127.0.0.1
# open http://127.0.0.1:4188/
```

The site runs the same decision logic in the browser with a locally modelled price feed — it is labelled as simulated, because it is. Nothing on the page touches the chain.

## Run the agent

```bash
cd agent
npm install

node agent.mjs --sim 10        # local simulation, no keys
node agent.mjs --live          # real chain check, sends only with a key
```

Every decision is appended to `decisions.jsonl`:

```json
{"at":"…","fair":0.08001,"pool":0.07922,"gapBps":99,"costBps":70,
 "netBps":29,"direction":"BUY","action":"WOULD_TRADE",
 "minOutRaw":"25060356347140684456"}
```

In `--live` mode the agent checks it is on the chain named by `CHAIN_ID` (133 in the demo, 177 on
mainnet), reads the pool reserves through `getReserves()`, and — with `PRIVATE_KEY` and
`SESSION_ADDRESS` set — calls `execute()`. Without a key it prints `WOULD_TRADE` and stops. See `agent/.env.example`.

## Contracts

```bash
cd contracts
forge test          # 38 passing
forge build
```

Both contracts are covered by `forge test` (38 tests):

```
BasisSession  24 passed   edge gate, size, cooldown, staleness, drawdown, roles,
                          sworn notes, receipts, throttling, permissionless stop,
                          risk-reducing exit
BasisVault    14 passed   shares, perf fee, NAV bounds, epochs, haircut, exit fee
```

### A stop nobody has to trust

`emergencyExit()` is permissionless. It reads the pool's own price (`slot0` → `poolPrice()`); if the pool
has fallen `stopBps` under the last fair price, the contract sells the entire risk inventory through the
same profit-floor path and halts the session. The agent's liveness or honesty is not part of the guarantee.

### Chained receipts

`receiptHead` and `receipt[noteId]` form a hash chain over settled predictions
(`keccak(previousHead, noteId, realisedBps, missed, timestamp)`). Change one outcome and every later hash
stops matching.

### Position lifecycle

The agent is not fire-and-forget. It holds one position at a time and closes it on the first of:

| Exit | Rule |
|---|---|
| converged | the basis returns inside `EXIT_BAND_BPS` (default 8) |
| stop | the pool moves `STOP_BPS` (default 120) against the entry |
| timeout | the position is older than `MAX_HOLD_SEC` (default 900) |

In live mode the exit is a real SELL through `closePosition()`, not a bookkeeping entry: the whole inventory
leaves with a slippage floor and no edge requirement, because the entry floor must never be able to trap a
losing position. If the agent restarts holding inventory, it adopts that position from the chain instead of
treating itself as flat. Only the pool-cheap side is traded: selling into a rich pool would need HSK
inventory on the exchange, which this session does not hold, and the agent says so instead of pretending.

### Sworn predictions and self-throttling

Before every swap the agent calls `swear(direction, predictedBps, fairPrice, observedAt, ttl)`.
The claim is stored by id and hashed, so it cannot be rewritten after the pool moves.
`execute(noteId, …)` refuses an unknown, expired, already-settled or mismatched note, then
grades the fill:

- realised edge ≥ predicted − 10 bps → **hit**, size budget grows by a quarter (capped at 100%)
- realised edge below that → **miss**, size budget is halved (floored at 10% of the policy cap)

The budget scales `maxTradeQuoteRaw`, so a demonstrated bad forecast directly shrinks what the
agent can risk next. The site shows the budget and the sworn accuracy next to the log.

`BasisSession` enforces, on-chain and per trade:

| Limit | Field | Effect |
|---|---|---|
| Trade size | `maxTradeQuoteRaw` | notional cap in quote units, both directions |
| Minimum edge | `minEdgeBps` | guaranteed output must beat fair value by this much |
| Drawdown | `maxDrawdownBps` | equity below `start × (1 − bps)` halts the session |
| Daily loss | `dailyLossLimitBps` | locks trading for the UTC day; `pokeDayLock()` persists the stop |
| Cadence | `cooldownSec` | no two fills inside the cooldown |
| Oracle sanity | `fairMaxAgeSec`, `maxFairDeviationBps` | stale or jumping reference prices are refused |
| Expiry | `validUntil` | the session dies on its own |
| Basis band | `maxBasisBps` | a fair price this far from the pool is treated as a bad feed, not an opportunity |

The profit floor is `minOutRaw`, checked twice: the router reverts if the pool cannot deliver it, and the contract independently requires that output to beat fair value by `minEdgeBps`. A losing fill cannot settle — it can only fail.

`pokeDayLock(fairPrice)` is a separate persistent action so the daily lock survives even when the trade that revealed it reverts.

### Deploy

```bash
cd contracts
export PRIVATE_KEY=…            # owner/deployer, never committed
export QUOTE_TOKEN=0xf1b50ed67a9e2cc94ad3c477779e2d4cbfff9029   # USDT
export RISK_TOKEN=0xB210D2120d57b758EE163cFfb43e73728c471Cf1    # WHSK
export SWAP_ROUTER=…           # HSKSwap router
export AGENT_ADDRESS=…         # the agent wallet
export MAX_TRADE_QUOTE=2000000 # 2 USDT
export MIN_EDGE_BPS=100
forge script script/Deploy.s.sol --rpc-url https://mainnet.hsk.xyz --broadcast
```

Then deposit quote liquidity into the session, call `startSession()`, and run the agent.

### Deployed on HSKChain Testnet (chain 133)

HSKSwap has no testnet deployment, so for the hackathon the protocol runs against a
**reference market** deployed alongside it by `script/DeployTestnet.s.sol`
(`src/ReferenceMarket.sol`): a 6-decimal test USDT, an 18-decimal test WHSK, a factory and a
pool the session reads its price from, and a constant-product router.

The venue behaves like a pool rather than a screenshot: every swap by the router moves the
reserves and **writes the post-trade price back into the pool's `slot0`**, so the price the
agent reads next is the price its own trade left behind. A keeper (`agent/keeper.mjs`) plays
the role other arbitrageurs play on a live pool — it rebalances the venue toward the live
exchange price, which is what lets a spread the agent entered actually converge.

Same contracts, same policy, same receipts — only the venue is local to the testnet.

```bash
cd contracts
export PRIVATE_KEY=…      # deployer, never committed
export AGENT_ADDRESS=…    # the agent wallet (also the router's keeper)
forge script script/DeployTestnet.s.sol:DeployTestnet --rpc-url https://testnet.hsk.xyz --broadcast
```

The script seeds 100 test USDT, deposits 20 into the vault, allocates 15 to the session
and opens it, so the deployed state is live the moment it finishes.

| Contract | Testnet address |
| --- | --- |
| BasisSession | `0x57a98e39635674edeb37a104fe16ff4a16751515` |
| BasisVault | `0x7d8e0318564cd9abf907b942f7df5378433a6125` |
| Reference pool | `0x0d8692e26f6545bf447c85229a51cd7ba5317e9a` |
| Router (keeper-gated mark) | `0xe13bd69fa33deaa570f61f16b74c7eb93f9da2f7` |
| Factory | `0x16becff0569be7f5b62caf8f438b1a8802383c39` |
| Test USDT / WHSK | `0xec559f4fec720c9eeaa57b61e9b696020e2ddf2b` / `0x31a9d9d2837b2bb31624712c76b4d2ae263e3d81` |

Explorer: `https://testnet-explorer.hskchain.net/address/<address>`.

### Two live cycles, start to finish

Run on 2 December 2026 against the deployed session above. The exchange side is
**HashKey Exchange's own public HSK/USDT ticker** (`https://api-glb.hashkey.com/quote/v1/ticker/price?symbol=HSKUSDT`),
polled with no key; the DEX side is the reference pool.

| Step | What happened | Transaction |
| --- | --- | --- |
| 1 | Keeper left the pool 250 bps under HashKey's price (a stale venue after a big sell) | `0xd0dc66295f2e6d3dd06c…` |
| 2 | Agent swore 187 bps net and bought 2.00 test USDT of WHSK | [`0xc18527b20d320db000a49fd55e1bc96e8bba0a7a64a0e981f935bc78aebb8d9d`](https://testnet-explorer.hskchain.net/tx/0xc18527b20d320db000a49fd55e1bc96e8bba0a7a64a0e981f935bc78aebb8d9d) |
| 3 | Keeper pulled the venue to HashKey's price (the arb being worked) | `0xa2714b70ec8a39eed3aa78f2e557782134573c8…` |
| 4 | Agent saw the gap converge and called `closePosition()` | [`0x750bf71e9361afd0efdade86b98916ec35f17f2263cc620361b38cca9be19bec`](https://testnet-explorer.hskchain.net/tx/0x750bf71e9361afd0efdade86b98916ec35f17f2263cc620361b38cca9be19bec) |

Result, read back from the session: equity **15.074803 test USDT** against a 15.000000 start
(**+0.074803 across two cycles, +50 bps on capital**), 2 sworn notes, **2 hits / 0 misses**
(187 sworn → 223 realised on the HashKey-feed cycle), size budget 100%, inventory flat,
`receiptHead` `0x762dee9cf291b33148f09867f70168a33044d32d9a31f49ff19ce73ecf39391e`.
The first cycle ran on the same contracts with a MEXC feed and netted +0.037653.

### What is real on testnet, and what is a stand-in

| Leg | Testnet (what judges see) | Mainnet (what the config points at) |
| --- | --- | --- |
| Exchange price | **real** — HashKey Exchange public ticker, no key, polled live | same feed |
| DEX venue | **stand-in** — our reference pool `0x0d86…7e9a`, because HSKSwap has no testnet deployment | **real** — HSKSwap WHSK/USDT pool `0x4ff515761864e7838B0AdB8b5b2B8B7A068905dC` (fee 3000) |
| Contracts | **real** — BasisSession and BasisVault, our code, on chain 133 | the same contracts, deployed with `Deploy.s.sol` |
| Trades, receipts, grading, balances | **real** — transactions on chain 133, readable on the explorer | same |

So the headline holds on mainnet (HashKey Exchange vs HSKSwap); on testnet the exchange leg is
HashKey and the DEX leg is a pool we deployed, which the site labels as a reference pool.

### The sandbox replays the same run every reload

The modelled market on the page draws from a seeded generator (seed `177` by default), so
every reload replays the same prices, fills and PnL — a retake matches the take before it.
Use `?seed=<n>` for a different run. `window.__basis` exposes `seed` and `ticks()` if you
want to check that two takes really are the same run.

### Serving the page (so the hero can read the real price)

`python3 -m http.server` serves the site fine — the hero then runs on its modelled feed and
says so. To show the **real** HashKey price in the hero, use the small included server, which
proxies the one public ticker the browser cannot read directly (no CORS):

```bash
python3 serve.py 4190      # page + /api/price (HashKey Exchange HSK/USDT)
```

With that running, the hero card and the top ticker read HashKey's live price next to the
pool's on-chain `slot0` from chain 133 and label themselves `LIVE · HASHKEY EXCHANGE`.

Running it yourself — keeper first, then the agent:

```bash
cd agent
CHAIN_ID=133 RPC_URL=https://testnet.hsk.xyz \
ROUTER_ADDRESS=0xe13bd69fa33deaa570f61f16b74c7eb93f9da2f7 \
SEED_STALE_BPS=250 SEED_HOLD_MS=28000 \
  node keeper.mjs

CHAIN_ID=133 RPC_URL=https://testnet.hsk.xyz \
SESSION_ADDRESS=0x57a98e39635674edeb37a104fe16ff4a16751515 \
RISK_TOKEN=0x31a9d9d2837b2bb31624712c76b4d2ae263e3d81 \
PAIR_ADDRESS=0x0d8692e26f6545bf447c85229a51cd7ba5317e9a \
FAIR_PRICE_URL=https://api-glb.hashkey.com/quote/v1/ticker/price?symbol=HSKUSDT \
  node agent.mjs --live
```

### The web chat and the agent CLI are the same policy language

The page's chat panel writes to the scripted book (it never signs anything from a browser),
and the CLI takes the same sentences through `POLICY_TEXT`. Both parse the same five knobs:

| You say | Contract field | CLI |
| --- | --- | --- |
| "only trade gaps over 40 bps" | `minEdgeBps` | `POLICY_TEXT="only trade gaps over 40 bps"` |
| "max 1 USDT per trade" | `maxTradeQuoteRaw` | `POLICY_TEXT="max 1 USDT per trade"` |
| "stop at 3% drawdown" | `maxDrawdownBps` | `POLICY_TEXT="stop at 3% drawdown"` |
| "cooldown 10s" | `cooldownSec` | `POLICY_TEXT="cooldown 10s"` |
| "trade WBTC" / "back to WHSK" | pair + session binding | `PAIR=WBTC/USDT` with its own `*_SESSION_ADDRESS` |

The difference is authority: in the browser these change the demo, in the CLI the agent then
submits to the session, and the session enforces its own copy of the policy on chain. When the
agent's local copy is looser than the chain's, the agent adopts the on-chain numbers
(`minEdgeBps`, `sizeBps`) before it trades — that is why a miss visibly halves the size it is
allowed to ask for.

To take deposits as well, deploy `BasisVault(USDT, owner, operator, feeRecipient)`,
point it at the session with `setRoles(owner, operator, feeRecipient, session)`,
`allocate()` working capital, and report the deployed capital with `reportNav()`
(within `maxUpdateDeltaBps`, once per `minUpdateInterval`). Depositors enter with
`deposit(assets)` and leave either instantly while idle cash covers it
(`withdraw`) or through a queued epoch (`requestWithdrawal` → `settleEpoch` →
`claim`).

## Status — what is real and what is not

Real and verified here: contract logic and **38 unit tests**, the agent decision loop (simulation and
live), **a live deployment on HSKChain Testnet (chain 133) with two completed, graded trade cycles**
(see above: **+0.074803 test USDT** on a 15.000000 start, 2 notes, 2 hits / 0 misses), a real exchange
feed on the fair side (HashKey Exchange's own HSK/USDT ticker), and a site that reads that session's
equity, notes and size budget straight from the testnet RPC. The HSKSwap router, factory, pool and token addresses in `config/addresses.json` are
verified on chain 177, not copied from a doc — the testnet venue is ours because HSKSwap has none.

Not done yet: no signed HashKey Exchange order access (the fair side is HashKey's public ticker; orders are not placed on the exchange leg),
no mainnet deployment (mainnet needs real HSK for gas; the fork run in `docs/` shows the full cycle
there), and the browser dashboard's prices are modelled and labelled as such — the on-chain readout
beside it is real.

## Why BASIS is original

The market is the idea: HashKey operates both the exchange book and the DEX pool that price the
same asset, so their divergence is a product rather than an inefficiency. Three parts only work
together:

- **A session contract that cannot be argued with.** Size, minimum edge, basis band, cooldown,
  daily loss, drawdown and expiry live in Solidity. The agent holds no key that can widen them.
- **Prediction before execution.** `swear()` stores direction, expected edge, fair price and pool
  price on-chain *before* the swap exists. `execute()` refuses an unknown, stale or mismatched note
  and grades the fill, so a bad forecast shrinks the next size budget instead of being retold.
- **Vault accounting that survives losses.** Shares, epoch withdrawals, a 20% fee only above the
  high-water mark, and a shortfall index that haircuts every claim pro rata rather than letting the
  first claimant drain the pool.

All of it is implemented in BASIS's own contracts and deployed on HSKChain Testnet (chain 133), where
every fill, receipt and grading step is a real transaction. The mainnet pool, router and factory
addresses in `config/addresses.json` were read from chain 177 itself, so the same policy runs there
unchanged once the session is deployed. The dashboard's prices are simulated and labelled as such;
nothing on the page touches the chain.

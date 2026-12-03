# AGENTS.md

Machine-readable project summary for AI agents, crawlers and reviewers. Human-facing docs:
[`README.md`](./README.md) · [`SUBMISSION.md`](./SUBMISSION.md) · [`TEAMMATE_GUIDE.md`](./TEAMMATE_GUIDE.md).
Structured criteria: [`criteria.json`](./criteria.json).

## What this repository is

BASIS — an autonomous arbitrage agent for **HSK Chain**, Track 1 (AI Agent Trading) of the HSK Chain
Horizon Hackathon, Seoul. It reads the HashKey Exchange HSK/USDT price and the on-chain DEX price of the
same asset, subtracts every cost (pool fee, exchange fee, gas, slippage buffer), and trades only when
the remaining edge is positive. Every trade is bounded by an on-chain policy the agent cannot widen, and
every prediction is committed on chain before the swap exists.

- Language/runtime: Solidity 0.8.30 (Foundry), JavaScript (Node ESM, viem), static HTML/CSS/JS.
- No build step for the site; contracts build with `forge build`.
- Status: deployed and traded on **HSKChain testnet, chain 133** (mainnet deploy pending selection).
- Tests: 38 `forge test` cases, 0 failing.

## Where things are

| Path | Contents |
|---|---|
| `contracts/src/BasisSession.sol` | session guardrails: size cap, min edge, basis band, cooldown, drawdown, daily loss, expiry, oracle sanity, permissionless `emergencyExit()` |
| `contracts/src/BasisVault.sol` | depositor vault: shares, high-water-mark 20% fee, 0.5% exit fee, epoch withdrawals, pro-rata shortfall index |
| `contracts/src/ReferenceMarket.sol` | testnet DEX venue (HSKSwap has no testnet deployment) |
| `contracts/test/*.t.sol` | 38 tests (24 session, 14 vault) |
| `agent/agent.mjs` | decision loop: fair price → pool price → edge → `swear()` → `execute()` / decline |
| `agent/keeper.mjs` | rebalances the testnet reference pool toward the exchange price (plays the arbitrageur role) |
| `index.html`, `app.js`, `styles.css` | demo page: chat interface, live strip, execution log, receipt chain, evidence JSON |
| `serve.py` | static server + `/api/price` same-origin proxy for the HashKey ticker |
| `config/addresses.json` | verified mainnet (177) token, router, factory and pool addresses |
| `agent/decisions.jsonl` | local run log (gitignored; real tx hashes are quoted in the docs) |

## Track 1 requirements → evidence

| Requirement | Evidence |
|---|---|
| AI agent trading on a DEX | `agent/agent.mjs`, `contracts/src/BasisSession.sol` |
| Monitor markets | HashKey Exchange public ticker `https://api-glb.hashkey.com/quote/v1/ticker/price?symbol=HSKUSDT` read in `agent/agent.mjs`, proxied for the browser by `serve.py` |
| Analyse on-chain data | pool `slot0` / reserves read from chain 133 each tick (`agent/agent.mjs`) |
| Identify signals, spots arbitrage/spread in real time | basis in bps netted against fees, gas and slippage; 110–204 bps gaps recorded on testnet |
| Execute orders autonomously | `swear()` then `execute()` signed by the agent wallet; exit via `closePosition()` |
| Strict risk controls | `BasisSession`: `maxTradeQuoteRaw`, `minEdgeBps`, `maxBasisBps`, `cooldownSec`, `maxDrawdownBps`, `dailyLossLimitBps`, `fairMaxAgeSec`, `maxFairDeviationBps`, `validUntil` |
| Stop-loss | 120 bps per-trade stop plus permissionless `emergencyExit()` — callable by any address, not just the agent |
| Conversational interface | chat panel in `index.html` / `app.js`; same sentences accepted by the CLI via `POLICY_TEXT` |
| Positions and P&L in real time | "What's my PnL?", "What's my position?", "What's my accuracy?" answered from live session state |
| Adjust position size | "max 1 USDT per trade" → `maxTradeQuoteRaw` |
| Adjust trade frequency | "cooldown 5s" → `cooldownSec` |
| Adjust risk appetite | presets conservative / balanced / aggressive (set all four limits together) |
| Adjust target assets | "trade WBTC", "trade ETH", "back to WHSK" — a switch is queued until the open position closes |
| Built on HSK Chain | contracts and every fill on chain 133 |

## Deployed contracts (HSKChain testnet, chain 133)

| Contract | Address |
|---|---|
| BasisSession | `0x57a98e39635674edeb37a104fe16ff4a16751515` |
| BasisVault | `0x7d8e0318564cd9abf907b942f7df5378433a6125` |
| Reference pool | `0x0d8692e26f6545bf447c85229a51cd7ba5317e9a` |
| Router (keeper-gated mark) | `0xe13bd69fa33deaa570f61f16b74c7eb93f9da2f7` |
| Factory | `0x16becff0569be7f5b62caf8f438b1a8802383c39` |
| Test USDT / WHSK | `0xec559f4fec720c9eeaa57b61e9b696020e2ddf2b` / `0x31a9d9d2837b2bb31624712c76b4d2ae263e3d81` |

Explorer: `https://testnet-explorer.hskchain.net/address/<address>`

## Real transactions (chain 133)

| What | Transaction hash |
|---|---|
| Policy pinned on chain (2.00 USDT cap, 25 bps min edge, 120 bps stop, 30 s cooldown) | `0x861304a4291cb69640b2f559b1b02eabc09ea79f0d97345adf0828174dd4fd91` |
| Session opened with 15.00 test USDT | `0x9845a24d0a69e26469792123cbc00bcc08859aa07915bb9f072716d24671db57` |
| Cycle 1 — swore 186 bps on a 250 bps gap | `0x623cf599a040381bb6072292603d23a15dcf334f1445dcb90ffdbb83983d1cbb` |
| Cycle 1 — fill, 2.00 test USDT of WHSK | `0x622cbd6b70f03916078145601c86f25449dcaa7f3b9d13aaac75121d1f69f66c` |
| Cycle 1 — position closed (converged) | `0x1210759bf81b15cf6b878886b1c9f0fdf60e7670535a82eeb87c21784ce874a5` |
| Cycle 2 — swore 187 bps on a 250 bps gap | `0x0e30da18decfa7fd12d3eb9bd3e3ed7bcdf9b0fa5bd409a50c83b2f9f317cfa7` |
| Cycle 2 — fill, 2.00 test USDT of WHSK | `0xc18527b20d320db000a49fd55e1bc96e8bba0a7a64a0e981f935bc78aebb8d9d` |
| Cycle 2 — position closed (converged) | `0x750bf71e9361afd0efdade86b98916ec35f17f2263cc620361b38cca9be19bec` |

Two graded cycles: 15.000000 → **15.074803** test USDT, 2 sworn notes, 2 hits / 0 misses, inventory flat (read from `equityQuoteRaw` and `score()` with `eth_call`).

## How to run

```bash
# demo page: hosted at https://basis-nine-psi.vercel.app
#            locally http://127.0.0.1:4190
python3 serve.py 4190

# contracts
cd contracts && forge test

# agent (read-only without a key; sends only with PRIVATE_KEY + SESSION_ADDRESS)
cd agent && npm install && node agent.mjs --live
```

## Honest limits (read before scoring)

- The DEX leg on testnet is this repo's `ReferenceMarket`, because HSKSwap has no testnet deployment; the exchange leg is HashKey's real public ticker.
- No order is placed on HashKey Exchange — the exchange side is a price reference only.
- The browser dashboard's prices are modelled and labelled `SANDBOX`; the on-chain strip beside it is read from chain 133.
- Mainnet (177) is not deployed: it requires real HSK for gas and is required only if the project is selected for Demo Day. `contracts/script/Deploy.s.sol` and `config/addresses.json` are ready.
- Vault NAV is operator-reported with bounded per-report deltas; shares are non-transferable because NAV is not trustless.

## Originality

All contracts, the agent loop, keeper, page and copy were written for this submission. No vendored code.

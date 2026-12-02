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
| Fill, note 7 | `0xb78d1a79f2d2fce7f9bd58065a3bf1c728c4b4d93be64a511d6ef86667715fd4` |
| Fill, note 1 | `0xde8488857da7bcbfbfd3292a5732d7ebe90a45ac8870f49dad8c9710efddc6fe` |
| Fill, note 2 | `0x8047afc64de61c99661f6a54e1fe6c951b9964686ef77eca92e9ef77dda9cc3d` |
| Position exit (converged) | `0xdddf34239fb3d34d3c007e88f1cdd27805a9e38ca87106801e476ee44c37f6c1` |

Two graded cycles: 15.000000 → **15.074803** test USDT, 2 sworn notes, 2 hits / 0 misses, inventory flat.

## How to run

```bash
# demo page: http://127.0.0.1:4190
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

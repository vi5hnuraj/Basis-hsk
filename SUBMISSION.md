# BASIS — HSK Chain Horizon Hackathon, Seoul

**Track 1 — AI Agent Trading**

| | |
|---|---|
| Repository | https://github.com/vi5hnuraj/Basis-hsk |
| Demo video | _link added after recording_ |
| Network shown | HSKChain **Testnet, chain 133** |
| Contracts | `BasisSession` · `BasisVault` · `ReferenceMarket` — 38 `forge test` cases passing |
| Demo page | `basis/.deploy-clean/index.html` (no build step) |
| Mainnet | deploy script and config ready; deployment follows demo-day selection |

---

## 1. What BASIS is, in one paragraph

HashKey operates both an exchange book and a DEX pool that price the same asset, so their
prices diverge. BASIS is an agent that reads both, subtracts every cost, and trades the gap —
but only inside guardrails it cannot widen, and only after committing its prediction on chain
before the swap exists. If the fill cannot be profitable, the contract reverts instead of
filling at a loss; if the pool breaks the stop distance, any address can close the position
without the agent being online or honest.

## 2. Track 1 requirements → where each one is satisfied

| Requirement from the brief | Status | Where |
|---|---|---|
| AI agent for automated trading on a DEX | done | `agent/agent.mjs`, `contracts/src/BasisSession.sol` |
| Monitor markets | done | HashKey Exchange public HSK/USDT ticker (fair side), polled each tick |
| Analyse on-chain data | done | pool `slot0` / reserves read from chain 133 every tick |
| Identify signals | done | basis in bps, net of pool fee, exchange fee, gas and slippage buffer |
| Execute orders autonomously | done | `swear()` then `execute()` signed by the agent wallet |
| Spot arbitrage / spread opportunities in real time | done | 110–450 bps gaps observed and traded in the two recorded cycles |
| Sustained profitability with strict risk controls | done | on-chain size cap, min edge, basis band, cooldown, drawdown, daily loss, expiry, oracle staleness |
| Stop-loss rules | done | 120 bps per-trade stop; permissionless `emergencyExit()` |
| Conversational interface | done | chat panel with typed commands and question chips |
| See positions and profit and loss in real time | done | “What's my PnL?” / “What's my position?” / “What's my accuracy?” answered from live session state |
| Adjust position size | done | “max 1 USDT per trade” → `maxTradeQuoteRaw` |
| Adjust trade frequency | done | “cooldown 5s” → `cooldownSec` |
| Adjust risk appetite | done | three presets set all four limits at once |
| Adjust target assets | done | “trade WBTC”, “trade ETH”, “back to WHSK” — queued until the open position closes |
| Built on HSK Chain | done | contracts and every fill on chain 133 |
| Original work, built during the hackathon | done | own contracts and agent; external code used only as reference material |
| Demo video + Git link | video pending, repo public | this file + `README.md` |

## 3. Deployed contracts (HSKChain Testnet, chain 133)

| Contract | Address | Explorer |
|---|---|---|
| BasisSession | `0x57a98e39635674edeb37a104fe16ff4a16751515` | [view](https://testnet-explorer.hskchain.net/address/0x57a98e39635674edeb37a104fe16ff4a16751515) |
| BasisVault | `0x7d8e0318564cd9abf907b942f7df5378433a6125` | [view](https://testnet-explorer.hskchain.net/address/0x7d8e0318564cd9abf907b942f7df5378433a6125) |
| Reference pool | `0x0d8692e26f6545bf447c85229a51cd7ba5317e9a` | [view](https://testnet-explorer.hskchain.net/address/0x0d8692e26f6545bf447c85229a51cd7ba5317e9a) |
| Router (keeper-gated mark) | `0xe13bd69fa33deaa570f61f16b74c7eb93f9da2f7` | [view](https://testnet-explorer.hskchain.net/address/0xe13bd69fa33deaa570f61f16b74c7eb93f9da2f7) |

### Real transactions behind the claims

| What | Transaction |
|---|---|
| Fill, note 7 | [0xb78d1a79…5fd4](https://testnet-explorer.hskchain.net/tx/0xb78d1a79f2d2fce7f9bd58065a3bf1c728c4b4d93be64a511d6ef86667715fd4) |
| Fill, note 1 | [0xde848885…c6fe](https://testnet-explorer.hskchain.net/tx/0xde8488857da7bcbfbfd3292a5732d7ebe90a45ac8870f49dad8c9710efddc6fe) |
| Fill, note 2 | [0x8047afc6…cc3d](https://testnet-explorer.hskchain.net/tx/0x8047afc64de61c99661f6a54e1fe6c951b9964686ef77eca92e9ef77dda9cc3d) |
| Position exit (converged) | [0xdddf3423…f6c1](https://testnet-explorer.hskchain.net/tx/0xdddf34239fb3d34d3c007e88f1cdd27805a9e38ca87106801e476ee44c37f6c1) |

Two graded cycles ran against a 15.000000 test-USDT session: equity **15.074803**, 2 sworn
notes, **2 hits / 0 misses**, size budget 100%, inventory flat. The fair side is HashKey
Exchange's own public ticker; the DEX side is our reference pool because HSKSwap has no
testnet deployment.

## 4. What is real, and what is a stand-in

| Piece | On testnet (what the demo shows) | On mainnet (config ready) |
|---|---|---|
| Exchange price | real — HashKey Exchange public ticker, no key | same feed |
| DEX venue | stand-in — our `ReferenceMarket`, clearly labelled | real HSKSwap WHSK/USDT pool, fee 3000 |
| Contracts | real — our Solidity, our deployment | same contracts, `Deploy.s.sol` |
| Fills, receipts, grading | real transactions on chain 133 | same |
| Dashboard prices | modelled, seeded, labelled `SANDBOX` | same page, same labels |
| Exchange orders | none placed — price reference only | same |

Nothing on the page pretends a modelled number is on chain: the sandbox card is labelled
`SANDBOX · SAME RULES, MODEL PRICES`, and the strip above it reads the deployed session.

## 5. Demo walkthrough (what the video shows)

| # | Beat | Time |
|---|---|---|
| 1 | Hero: the thesis — two prices, one operator | 10s |
| 2 | Live strip: HashKey ticker beside the on-chain pool, real addresses | 15s |
| 3 | Chat: ask PnL, set `max 1 USDT per trade`, `stop at 3% drawdown`, ask again | 45s |
| 4 | Switch market: `Trade WBTC` queues, then applies itself when the position closes | 25s |
| 5 | Crash: pool −250 bps → `STOPPED` row, badge `HALTED`, `Resume` | 25s |
| 6 | Log filter, then Evidence JSON + footer contract links | 25s |

Run locally: `cd basis/.deploy-clean && python3 serve.py 4190` → http://127.0.0.1:4190

## 6. Originality

All contracts, the agent loop, the keeper, the page and its copy were written for this
submission. Other hackathon entries were read only as background reading; no code, naming,
copy or assets were taken from them. Third-party dependencies are ordinary libraries
(Foundry, viem, no framework on the page).

## 7. After the event

If selected for Demo Day (announced 4 December), the same `Deploy.s.sol` deploys to HSK Chain
mainnet (177) against the verified HSKSwap WHSK/USDT pool `0x4ff51576…05dc`; the only new
requirement is real HSK for gas. Prize claims require that mainnet deployment, so it is
planned for immediately after selection.

## 8. Honest limitations

- No HashKey Exchange order access: the exchange leg is a price reference, not an execution venue.
- Drawdown, daily loss, expiry and cooldown are enforced on chain; the browser demo replays them as a simulation.
- Vault NAV is operator-reported with bounded per-report deltas and rate limits; shares are deliberately non-transferable because NAV is not trustless.
- Mainnet is not deployed yet — testnet only, as allowed for submission.

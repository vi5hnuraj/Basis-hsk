# BASIS — HSK Chain Horizon Hackathon, Seoul

**Track 1 — AI Agent Trading**

| | |
|---|---|
| Repository | https://github.com/vi5hnuraj/Basis-hsk |
| Demo video | [youtu.be/J_nj-e9O4gY](https://youtu.be/J_nj-e9O4gY) — 3:36 narrated |
| Network shown | HSKChain **Testnet, chain 133** |
| Contracts | `BasisSession` · `BasisVault` · `ReferenceMarket` — 38 `forge test` cases passing |
| Demo page | **live:** [basis-nine-psi.vercel.app](https://basis-nine-psi.vercel.app) · local: `python3 serve.py 4190` (no build step) |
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
| Spot arbitrage / spread opportunities in real time | done | 110–204 bps gaps observed and traded in the two recorded cycles |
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
| Demo video + Git link | done — video live, repo public | this file + `README.md` |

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
| Policy pinned on chain (2.00 USDT cap, 25 bps min edge, 120 bps stop, 30 s cooldown) | [0x861304a4…fd91](https://testnet-explorer.hskchain.net/tx/0x861304a4291cb69640b2f559b1b02eabc09ea79f0d97345adf0828174dd4fd91) |
| Session opened with 15.00 test USDT | [0x9845a24d…db57](https://testnet-explorer.hskchain.net/tx/0x9845a24d0a69e26469792123cbc00bcc08859aa07915bb9f072716d24671db57) |
| Cycle 1 — swore 186 bps on a 250 bps gap | [0x623cf599…1cbb](https://testnet-explorer.hskchain.net/tx/0x623cf599a040381bb6072292603d23a15dcf334f1445dcb90ffdbb83983d1cbb) |
| Cycle 1 — fill, 2.00 test USDT of WHSK | [0x622cbd6b…f66c](https://testnet-explorer.hskchain.net/tx/0x622cbd6b70f03916078145601c86f25449dcaa7f3b9d13aaac75121d1f69f66c) |
| Cycle 1 — position closed (converged) | [0x1210759b…74a5](https://testnet-explorer.hskchain.net/tx/0x1210759bf81b15cf6b878886b1c9f0fdf60e7670535a82eeb87c21784ce874a5) |
| Cycle 2 — swore 187 bps on a 250 bps gap | [0x0e30da18…cfa7](https://testnet-explorer.hskchain.net/tx/0x0e30da18decfa7fd12d3eb9bd3e3ed7bcdf9b0fa5bd409a50c83b2f9f317cfa7) |
| Cycle 2 — fill, 2.00 test USDT of WHSK | [0xc18527b2…8d9d](https://testnet-explorer.hskchain.net/tx/0xc18527b20d320db000a49fd55e1bc96e8bba0a7a64a0e981f935bc78aebb8d9d) |
| Cycle 2 — position closed (converged) | [0x750bf71e…9bec](https://testnet-explorer.hskchain.net/tx/0x750bf71e9361afd0efdade86b98916ec35f17f2263cc620361b38cca9be19bec) |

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

| # | Section | Starts |
|---|---|---|
| 1 | The thesis: two prices, one operator | 0:00 |
| 2 | The decision loop, cost-netted, with the prediction committed on chain first | 0:20 |
| 3 | The guardrails, written in Solidity and not widenable by the agent | 0:44 |
| 4 | Vault economics: shares, high-water-mark fee, bounded operator-reported NAV | 1:10 |
| 5 | Conversational control: PnL, size cap, drawdown, cooldown, asset switch | 1:40 |
| 6 | The crash: `STOPPED` row, permissionless `emergencyExit()` | 2:05 |
| 7 | The eight real transactions on chain 133, opened on the explorer | 2:27 |
| 8 | Sworn predictions graded, receipts keccak-chained | 2:53 |
| 9 | Originality, the 38 passing tests, close | 3:13 |

Run locally: `python3 serve.py 4190` from the repo root → http://127.0.0.1:4190 — or use the hosted page, https://basis-nine-psi.vercel.app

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

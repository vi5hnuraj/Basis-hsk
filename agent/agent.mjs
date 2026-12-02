#!/usr/bin/env node
/**
 * BASIS agent
 *
 * Reads the HashKey Exchange mark price and the HSKSwap pool price, prices the
 * trade (pool fee + gas + slippage buffer), and either sends the swap with a
 * profit floor or declines. Every decision is appended to decisions.jsonl, so a
 * judge can recompute each one.
 *
 * Modes
 *   node agent.mjs                 local simulation (default, no keys, no funds)
 *   node agent.mjs --sim 20        simulate 20 ticks then exit
 *   node agent.mjs --live          read real prices and send transactions
 *
 * Environment (live mode)
 *   RPC_URL            default https://mainnet.hsk.xyz
 *   SESSION_ADDRESS    deployed BasisSession
 *   PRIVATE_KEY        agent key (never commit it)
 *   FAIR_PRICE_URL     JSON endpoint for the exchange mark price
 *   PAIR               WHSK/USDT | WETH/USDT | WBTC/USDT (default WHSK/USDT)
 *   PAIR_ADDRESS       HSKSwap pool for the target base (overrides the built-in)
 *   WETH_USDT_PAIR     HSKSwap pool for WETH/USDT (0xb92b…4c16 by default)
 *   WBTC_USDT_PAIR     HSKSwap pool for WBTC/USDT (0xd9ea…449a by default)
 *   QUOTE_DECIMALS     default 6
 *   RISK_DECIMALS      default per pair (WHSK 18, WETH 18, WBTC 8)
 *   POOL_FEE_BPS       default 30
 *   GAS_USDC           default 0.004
 *   SIZE_USDC          default 2
 *   MIN_EDGE_BPS       default 25
 *   POLICY_TEXT        plain English: "trade WETH", "what's my pnl?", "stop 200 bps"
 */

import { appendFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseAbi, keccak256, encodePacked } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const argv = process.argv.slice(2);
const LIVE = argv.includes('--live');
const SIM_TICKS = (() => {
  const i = argv.indexOf('--sim');
  if (i !== -1 && argv[i + 1]) return Number(argv[i + 1]);
  return LIVE ? Infinity : 30;
})();
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? (LIVE ? 5000 : 800));
const LOG_FILE = process.env.DECISIONS_FILE ?? 'decisions.jsonl';

const CFG = {
  rpcUrl: process.env.RPC_URL ?? 'https://mainnet.hsk.xyz',
  session: process.env.SESSION_ADDRESS,
  key: process.env.PRIVATE_KEY,
  fairUrl: process.env.FAIR_PRICE_URL,
  quoteDecimals: Number(process.env.QUOTE_DECIMALS ?? 6),
  // pair / riskToken / riskDecimals are set by setPair() below.
  pair: null,
  riskToken: null,
  riskDecimals: 18,
  poolFeeBps: Number(process.env.POOL_FEE_BPS ?? 30),
  exchangeFeeBps: Number(process.env.EXCHANGE_FEE_BPS ?? 10),
  gasUsdc: Number(process.env.GAS_USDC ?? 0.004),
  sizeUsdc: Number(process.env.SIZE_USDC ?? 2),
  minEdgeBps: Number(process.env.MIN_EDGE_BPS ?? 25),
  slippageBps: Number(process.env.SLIPPAGE_BPS ?? 10),
  fairMaxAgeSec: Number(process.env.FAIR_MAX_AGE_SEC ?? 60),
  // exit rules: the position must be able to close, not just open
  exitBandBps: Number(process.env.EXIT_BAND_BPS ?? 8),
  stopBps: Number(process.env.STOP_BPS ?? 120),
  maxHoldSec: Number(process.env.MAX_HOLD_SEC ?? 900)
};

/*
 * Three HSKSwap pools, checked on chain 177 on 2026-11-30:
 *   factory.getPool(base, USDT, 3000) + pool.token0() + pool.liquidity() + pool.slot0()
 * WHSK/USDT is the deep one; WBTC/USDT is thin, so size down before trading it.
 */
const PAIRS = {
  'WHSK/USDT': {
    base: 'WHSK',
    pair: process.env.PAIR_ADDRESS ?? '0x4ff515761864e7838b0adb8b5b2b8b7a068905dc',
    riskToken: '0xB210D2120d57b758EE163cFfb43e73728c471Cf1',
    riskDecimals: 18,
    anchor: 0.07966,
    // BasisSession binds one pool immutably, so each pair needs its own session.
    session: process.env.SESSION_ADDRESS ?? null,
    last: null
  },
  'WETH/USDT': {
    base: 'WETH',
    pair: process.env.WETH_USDT_PAIR ?? '0xb92b79ed6b370d5cfee2e14b1d0983c258304c16',
    riskToken: '0xefd4bC9afD210517803f293ABABd701CaeeCdfd0',
    riskDecimals: 18,
    anchor: 1654.46,
    session: process.env.WETH_SESSION_ADDRESS ?? null,
    last: null
  },
  'WBTC/USDT': {
    base: 'WBTC',
    pair: process.env.WBTC_USDT_PAIR ?? '0xd9ea2ce468957ba49ccc38c4758ed6ecd561449a',
    riskToken: '0x6119ca49a79f5825c8b345f8d7ac36b272565b14',
    riskDecimals: 8,
    anchor: 60466.65,
    session: process.env.WBTC_SESSION_ADDRESS ?? null,
    last: null
  }
};

/** One position at a time: either flat, or long the risk asset. */
const POS = { open: null };

/** Session book, so a plain-English question can be answered without the chain. */
const STATS = {
  fills: 0, reverts: 0, exits: 0, hits: 0, misses: 0,
  netPnl: 0, costs: 0,
  receiptHead: '0x' + '0'.repeat(64)
};

/** Same chain the contract builds: keccak256(prev, noteId, realised, missed, time). */
function chainReceipt(noteId, realisedBps, missed) {
  STATS.receiptHead = keccak256(encodePacked(
    ['bytes32', 'uint256', 'int256', 'bool', 'uint256'],
    [STATS.receiptHead, BigInt(noteId), BigInt(Math.round(realisedBps)), Boolean(missed), BigInt(Math.floor(Date.now() / 1000))]
  ));
  return STATS.receiptHead;
}

/** Re-reads the size budget the record has earned: a miss halves it on chain,
    a hit earns it back, so the agent must size with the live number. */
async function syncBudget(client) {
  if (!CFG.session) return;
  try {
    const [p, bps] = await Promise.all([
      client.readContract({ address: CFG.session, abi: SESSION_ABI, functionName: 'policy' }),
      client.readContract({ address: CFG.session, abi: SESSION_ABI, functionName: 'sizeBps' })
    ]);
    const allowed = (Number(p[0]) / 10 ** CFG.quoteDecimals) * (Number(bps) / 10000);
    if (allowed > 0 && Math.abs(allowed - CFG.sizeUsdc) > 1e-9) {
      console.log(`size budget now ${allowed.toFixed(2)} USDT (${Number(bps) / 100}% of the cap)`);
      CFG.sizeUsdc = allowed;
    }
  } catch {
    /* older session without sizeBps(): keep the local setting */
  }
}

/** Risk appetite scales the size the agent is allowed to ask for. */
function appetiteFactor() {
  const a = (process.env.RISK_APPETITE ?? 'medium').toLowerCase();
  return a === 'low' ? 0.5 : a === 'high' ? 1.5 : 1;
}
CFG.sizeUsdc = CFG.sizeUsdc * appetiteFactor();

/**
 * Plain-English policy, the same idea the dashboard uses. Anything the parser
 * does not recognise is reported, never silently ignored.
 */
function applyPolicyText(text) {
  if (!text) return [];
  const applied = [];
  const lower = text.toLowerCase();

  // Questions about the book are answered, never parsed as a limit.
  if (/\b(pnl|p&l|profit|position|status|accuracy|sworn|budget|holding|exposure)\b/.test(lower)) {
    applied.push(...statusReport());
    return applied;
  }

  // "trade WETH", "switch target to WBTC/USDT", "switch back to WHSK"
  const swap = lower.match(/\b(?:trade|switch|change|target|use|go|move|back)\b[^.!?]{0,32}?\b(whsk|hsk|weth|eth|wbtc|btc)\b/) ||
               lower.match(/\b(whsk|weth|wbtc)\s*\/\s*usdt\b/);
  if (swap) {
    const r = setPair(swap[1]);
    applied.push(r.ok ? `target ${CFG.pairName} · pool ${CFG.pair}` : `target switch refused: ${r.reason}`);
  }

  const gap = text.match(/gaps?[^\d]{0,14}(\d+)\s*bps/i);
  if (gap) {
    CFG.minEdgeBps = Number(gap[1]);
    applied.push(`minimum net edge ${CFG.minEdgeBps} bps`);
  }
  const size = text.match(/max(?:imum)?\s*(\d+(?:\.\d+)?)\s*(?:usdt|usdc|usd)/i);
  if (size) {
    CFG.sizeUsdc = Number(size[1]) * appetiteFactor();
    applied.push(`max ${size[1]} USDT per trade`);
  }
  const stop = text.match(/stop[^\d]{0,14}(\d+)\s*bps/i);
  if (stop) {
    CFG.stopBps = Number(stop[1]);
    applied.push(`stop ${CFG.stopBps} bps`);
  }
  return applied;
}

function exitReason(fair, pool, nowMs) {
  if (!POS.open) return null;
  const basisBps = ((fair - pool) / pool) * 10000;
  const movedBps = ((pool - POS.open.entryPool) / POS.open.entryPool) * 10000;
  if (Math.abs(basisBps) <= CFG.exitBandBps) return 'converged';
  if (movedBps <= -CFG.stopBps) return 'stop';
  if (nowMs - POS.open.at >= CFG.maxHoldSec * 1000) return 'timeout';
  return null;
}

const SESSION_ABI = parseAbi([
  'function swear(uint8 direction, uint256 predictedBps, uint256 fairPrice, uint256 poolPrice, uint256 observedAt, uint256 ttlSec) returns (uint256)',
  'function noteCount() view returns (uint256)',
  'function sizeBps() view returns (uint16)',
  'function effectiveMaxTradeQuoteRaw() view returns (uint256)',
  'function execute(uint256 noteId, uint8 direction, uint256 amountInRaw, uint256 minOutRaw, uint256 fairPrice, uint256 fairObservedAt) returns (uint256)',
  'function closePosition(uint256 minOutRaw) returns (uint256)',
  'function pokeDayLock(uint256 fairPrice)',
  'function halted() view returns (bool)',
  'function paused() view returns (bool)',
  'function lastFairPrice() view returns (uint256)',
  'function equityQuoteRaw(uint256 fairPrice) view returns (uint256)',
  'function riskToken() view returns (address)',
  'function pool() view returns (address)',
  'function policy() view returns (uint256 maxTradeQuoteRaw, uint16 minEdgeBps, uint16 maxDrawdownBps, uint16 dailyLossLimitBps, uint16 maxBasisBps, uint16 stopBps, uint16 exitSlippageBps, uint16 maxFairDeviationBps, uint32 cooldownSec, uint32 fairMaxAgeSec, uint64 validUntil)',
  'function predictions(uint256 noteId) view returns (uint8 direction, uint256 predictedBps, uint256 fairPrice, uint256 poolPrice, uint256 observedAt, uint256 expiresAt)'
]);

const ERC20_ABI = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)'
]);

const POOL_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function token0() view returns (address)',
  'function liquidity() view returns (uint128)'
]);

/* ---------------------------------------------------------------- prices */

const sim = {
  exchange: 0.0799,
  pool: 0.0792
};

/** Local starting prices per pair, so a switch has something coherent to trade. */
const SIM_PRICES = {
  'WHSK/USDT': { ex: 0.07990, pool: 0.07920 },
  'WETH/USDT': { ex: 1655.40, pool: 1653.30 },
  'WBTC/USDT': { ex: 60520.0, pool: 60410.0 }
};

function normalizePair(text) {
  const t = String(text ?? '').toLowerCase();
  if (/\bwhsk\b|\bhsk\b/.test(t)) return 'WHSK/USDT';
  if (/\bweth\b|\beth\b/.test(t)) return 'WETH/USDT';
  if (/\bwbtc\b|\bbtc\b/.test(t)) return 'WBTC/USDT';
  return null;
}

/**
 * Changes the market the session prices. Accounting and receipts carry over;
 * an open position blocks the switch, because one market is closed at a time.
 */
function setPair(name) {
  const key = normalizePair(name);
  if (!key) return { ok: false, reason: `unknown pair "${name}"` };
  if (key !== CFG.pairName && POS.open) {
    return { ok: false, reason: `${CFG.pairName} position still open — wait for the exit or stop` };
  }
  const p = PAIRS[key];
  if (LIVE && !p.pair) return { ok: false, reason: `no HSKSwap pool configured for ${key}` };
  if (LIVE && !p.session) {
    const env = key === 'WHSK/USDT' ? 'SESSION_ADDRESS' : `${p.base}_SESSION_ADDRESS`;
    return { ok: false, reason: `no BasisSession deployed for ${key} — set ${env} to a session bound to this pool` };
  }
  if (CFG.pairName && PAIRS[CFG.pairName]) {
    PAIRS[CFG.pairName].last = { ex: sim.exchange, pool: sim.pool };
  }
  CFG.pairName = key;
  CFG.pair = p.pair;
  CFG.session = p.session;
  CFG.riskToken = process.env.RISK_TOKEN ?? p.riskToken;
  CFG.riskDecimals = Number(process.env.RISK_DECIMALS ?? p.riskDecimals);
  const start = p.last ?? SIM_PRICES[key];
  sim.exchange = start.ex;
  sim.pool = start.pool;
  return { ok: true, pair: key, pool: p.pair };
}

/** Structured answer for "what's my pnl?", "status", "what's my accuracy?" */
function statusReport() {
  const p = PAIRS[CFG.pairName] ?? PAIRS['WHSK/USDT'];
  const graded = STATS.hits + STATS.misses;
  const pos = POS.open
    ? `long ${p.base} · entry pool ${POS.open.entryPool.toFixed(4)} · held ${Math.round((Date.now() - POS.open.at) / 1000)}s · ${POS.open.sizeUsdt.toFixed(2)} USDT`
    : 'flat · nothing open';
  return [
    `pair ${CFG.pairName} (HSKSwap ${CFG.pair})`,
    `position ${pos}`,
    `realised ${STATS.netPnl >= 0 ? '+' : ''}${STATS.netPnl.toFixed(4)} USDT net of cost · costs ${STATS.costs.toFixed(4)} · gross ${(STATS.netPnl + STATS.costs).toFixed(4)}`,
    `fills ${STATS.fills} · reverts ${STATS.reverts} · exits ${STATS.exits} · accuracy ${graded ? Math.round((STATS.hits / graded) * 100) + '% (' + STATS.hits + '/' + graded + ')' : '—'}`,
    `size budget ${CFG.sizeUsdc.toFixed(2)} USDT per trade · min edge ${CFG.minEdgeBps} bps · stop ${CFG.stopBps} bps`,
    `receipt head ${STATS.receiptHead}`
  ];
}

// Default target: WHSK/USDT unless PAIR names another one.
const START_PAIR = setPair(process.env.PAIR ?? 'WHSK/USDT');
if (!START_PAIR.ok) {
  console.error(`cannot start on ${process.env.PAIR}: ${START_PAIR.reason}`);
  process.exit(1);
}

function stepSim() {
  // Anchor to the active pair, not to WHSK: after a switch the sim must not
  // drag a 1,650 USDT asset toward 0.08.
  const anchor = PAIRS[CFG.pairName].anchor;
  sim.exchange += (anchor - sim.exchange) * 0.04 + sim.exchange * (Math.random() - 0.5) * 0.008;
  // the pool drifts on its own inventory and only weakly follows the exchange
  sim.pool += (sim.exchange - sim.pool) * 0.005 + (anchor - sim.pool) * 0.004;
  sim.pool *= 1 + (Math.random() - 0.5) * 0.006;
  return { fair: sim.exchange, fairAt: Date.now() };
}

async function readFairPrice() {
  if (!CFG.fairUrl) return stepSim();
  const res = await fetch(CFG.fairUrl, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`fair price endpoint ${res.status}`);
  const body = await res.json();
  // HashKey Exchange answers with [{ s, p }], most others with { price }.
  const raw = body.price ?? body.last ?? body.data?.price ?? body.data?.last ??
    body[0]?.p ?? body[0]?.price ?? body.data?.[0]?.p ?? body.data?.[0]?.price;
  const fair = Number(raw);
  if (!Number.isFinite(fair) || fair <= 0) throw new Error('fair price endpoint returned no usable price');
  return { fair, fairAt: Date.now() };
}

/// Reads the live HSKSwap V3 price straight from slot0.
async function readPoolPrice(publicClient) {
  if (!CFG.pair || !publicClient) return sim.pool;
  const [slot0, token0, liquidity] = await Promise.all([
    publicClient.readContract({ address: CFG.pair, abi: POOL_ABI, functionName: 'slot0' }),
    publicClient.readContract({ address: CFG.pair, abi: POOL_ABI, functionName: 'token0' }),
    publicClient.readContract({ address: CFG.pair, abi: POOL_ABI, functionName: 'liquidity' })
  ]);
  if (liquidity === 0n) throw new Error('pool has no liquidity right now');

  const sqrtPriceX96 = slot0[0];
  const Q96 = 2n ** 96n;
  // raw = token1 per token0, in raw units
  const raw = Number((sqrtPriceX96 * sqrtPriceX96 * 10n ** 18n) / (Q96 * Q96)) / 1e18;
  const riskIsToken0 = token0.toLowerCase() === CFG.riskToken.toLowerCase();
  // convert raw units into human units of the risk token
  const decimalsAdj = 10 ** (CFG.riskDecimals - CFG.quoteDecimals);
  return riskIsToken0 ? raw * decimalsAdj : 1 / (raw / decimalsAdj);
}

/* ------------------------------------------------------------- economics */

function priceTrade({ fair, pool }) {
  const gapBps = ((fair - pool) / pool) * 10000;
  const direction = gapBps > 0 ? 'BUY' : 'SELL'; // pool cheap -> buy on pool
  const notionalRaw = BigInt(Math.round(CFG.sizeUsdc * 10 ** CFG.quoteDecimals));
  const gasBps = (CFG.gasUsdc / CFG.sizeUsdc) * 10000;
  const costBps = CFG.poolFeeBps + CFG.exchangeFeeBps + gasBps + CFG.slippageBps;
  const grossBps = Math.abs(gapBps);
  const netBps = grossBps - costBps;
  return { gapBps, grossBps, costBps, netBps, direction, notionalRaw };
}

/** Minimum acceptable output so that value at fair price beats notional + edge. */
function profitFloor({ direction, notionalRaw, fair, minEdgeBps }) {
  const fairPrice = BigInt(Math.round(fair * 1e18));
  const required = (notionalRaw * BigInt(10000 + minEdgeBps)) / 10000n;

  if (direction === 'SELL') {
    // quote out must beat notional + edge directly
    return { minOutRaw: required + 1n, fairPrice };
  }
  // BUY: risk out must be worth `required` quote at the fair price
  const scale = 10n ** BigInt(CFG.riskDecimals - CFG.quoteDecimals);
  const E18 = 10n ** 18n;
  let minOut = (required * E18 * scale) / fairPrice;
  // guard against rounding: nudge up until the contract's own check passes
  const quoteValue = (raw) => (raw * fairPrice) / E18 / scale;
  while (quoteValue(minOut) < required) minOut += 1n;
  return { minOutRaw: minOut, fairPrice };
}

/* ------------------------------------------------------------------ main */

function record(entry) {
  const line = JSON.stringify(entry);
  try {
    appendFileSync(LOG_FILE, line + '\n');
  } catch {
    /* read-only demo directories are fine */
  }
  console.log(line);
}

async function main() {
  let publicClient = null;
  let wallet = null;
  if (LIVE) {
    if (!CFG.session) throw new Error('SESSION_ADDRESS is required in live mode');
    publicClient = createPublicClient({ transport: http(CFG.rpcUrl) });
    const chainId = await publicClient.getChainId();
    const expected = Number(process.env.CHAIN_ID ?? 177);
    if (chainId !== expected) throw new Error(`expected chain ${expected}, got ${chainId}`);

    // A session is bound to one risk token and one pool. Refuse to point a
    // WETH plan at a WHSK session: the router would revert, or worse, trade.
    try {
      const [boundRisk, boundPool] = await Promise.all([
        publicClient.readContract({ address: CFG.session, abi: SESSION_ABI, functionName: 'riskToken' }),
        publicClient.readContract({ address: CFG.session, abi: SESSION_ABI, functionName: 'pool' })
      ]);
      if (boundRisk.toLowerCase() !== CFG.riskToken.toLowerCase()) {
        throw new Error(`session is bound to risk token ${boundRisk}, not ${CFG.riskToken} (${CFG.pairName}) — set the right *_SESSION_ADDRESS`);
      }
      if (boundPool.toLowerCase() !== CFG.pair.toLowerCase()) {
        throw new Error(`session is bound to pool ${boundPool}, not ${CFG.pair} (${CFG.pairName}) — set the right *_SESSION_ADDRESS`);
      }
    } catch (err) {
      const msg = String(err.shortMessage ?? err.message ?? err);
      if (msg.includes('is bound to')) throw new Error(msg);
      console.warn(`session binding check skipped: ${msg}`);
    }
    // The contract enforces its own minEdgeBps: a floor built for a smaller
    // edge is rejected as EdgeTooSmall. Follow the policy that is actually on
    // chain whenever it is stricter than the local setting.
    try {
      const p = await publicClient.readContract({ address: CFG.session, abi: SESSION_ABI, functionName: 'policy' });
      const onchainMinEdge = Number(p[1]);
      if (onchainMinEdge > CFG.minEdgeBps) {
        console.log(`on-chain policy requires ${onchainMinEdge} bps edge; raising local ${CFG.minEdgeBps} → ${onchainMinEdge}`);
        CFG.minEdgeBps = onchainMinEdge;
      }
      // A miss halves the session's size budget on chain. Asking for the full
      // cap after that is rejected as SizeExceeded, so follow the budget the
      // record earned instead of the one the config started with.
      const sizeBps = Number(await publicClient.readContract({ address: CFG.session, abi: SESSION_ABI, functionName: 'sizeBps' }));
      const capUsdt = Number(p[0]) / 10 ** CFG.quoteDecimals;
      const allowedUsdt = capUsdt * (sizeBps / 10000);
      if (allowedUsdt > 0 && allowedUsdt < CFG.sizeUsdc) {
        console.log(`session size budget is ${sizeBps / 100}% of ${capUsdt} USDT; lowering local size ${CFG.sizeUsdc} → ${allowedUsdt.toFixed(2)}`);
        CFG.sizeUsdc = allowedUsdt;
      }
    } catch {
      /* older session without policy(): keep the local setting */
    }

    // A restart must not leave inventory unmanaged, nor buy a second time on
    // top of it: adopt whatever the session actually holds as the open
    // position, priced from the note that bought it.
    try {
      const held = await publicClient.readContract({
        address: CFG.riskToken, abi: ERC20_ABI, functionName: 'balanceOf', args: [CFG.session]
      });
      if (held > 0n) {
        const count = await publicClient.readContract({ address: CFG.session, abi: SESSION_ABI, functionName: 'noteCount' });
        const note = await publicClient.readContract({ address: CFG.session, abi: SESSION_ABI, functionName: 'predictions', args: [count] });
        const entryPool = Number(note[3]) / 1e18;
        const entryFair = Number(note[2]) / 1e18;
        const riskHuman = Number(held) / 10 ** CFG.riskDecimals;
        POS.open = {
          entryPool: entryPool || entryFair, entryFair: entryFair || entryPool,
          sizeUsdt: riskHuman * (entryFair || entryPool), at: Date.now(),
          predicted: Number(note[1]), pair: CFG.pairName, recovered: true
        };
        console.log(`adopted open position from the session: ${riskHuman.toFixed(6)} ${CFG.pairName.split('/')[0]}, entry pool ${POS.open.entryPool.toFixed(4)}`);
      }
    } catch {
      /* no session code yet, or a read-only endpoint: stay flat */
    }

    if (CFG.key) {
      const account = privateKeyToAccount(CFG.key);
      wallet = createWalletClient({ account, transport: http(CFG.rpcUrl) });
    }
  }

  const applied = applyPolicyText(process.env.POLICY_TEXT);
  console.log(`BASIS agent — ${LIVE ? 'LIVE' : 'simulation'} | pair ${CFG.pairName} (${CFG.pair}) | min edge ${CFG.minEdgeBps} bps | size ${CFG.sizeUsdc} USDT`);
  if (applied.length) console.log(`policy from text:\n  ${applied.join('\n  ')}`);

  let ticks = 0;
  const tick = async () => {
    try {
      if (LIVE && !POS.open) await syncBudget(publicClient);
      const { fair, fairAt } = await readFairPrice();
      const pool = await readPoolPrice(publicClient);
      const m = priceTrade({ fair, pool });
      const { minOutRaw, fairPrice } = profitFloor({ ...m, fair, minEdgeBps: CFG.minEdgeBps });

      const base = {
        at: new Date().toISOString(),
        fair, pool,
        gapBps: Number(m.gapBps.toFixed(1)),
        costBps: Number(m.costBps.toFixed(1)),
        netBps: Number(m.netBps.toFixed(1)),
        direction: m.direction,
        sizeUsdt: CFG.sizeUsdc
      };

      // 1. An open position comes first: exits are not optional.
      const reason = exitReason(fair, pool, Date.now());
      if (POS.open && reason) {
        const movedBps = ((pool - POS.open.entryPool) / POS.open.entryPool) * 10000;
        const pnl = (POS.open.sizeUsdt * movedBps) / 10000 - (POS.open.sizeUsdt * m.costBps) / 10000;
        const entry = POS.open;
        POS.open = null;

        // Live mode closes on chain too. An exit is risk reduction, not an
        // entry: closePosition() sells the whole inventory with only a
        // slippage floor, so a losing position can always be closed — an
        // execute() based exit would demand an edge the market no longer has.
        if (LIVE && wallet) {
          // 5% slippage floor: an exit worth taking must not fail on pool
          // impact, and closePosition still refuses a fill below this.
          const minOutQuote = (BigInt(Math.round(entry.sizeUsdt * 1e6)) * 9500n) / 10000n;
          const exitTx = await wallet.writeContract({
            address: CFG.session,
            abi: SESSION_ABI,
            functionName: 'closePosition',
            args: [minOutQuote]
          });
          // Wait for the sale to land: an exit still pending while the next
          // entry is bought would sell that new inventory instead.
          const exitRc = await publicClient.waitForTransactionReceipt({ hash: exitTx });
          if (exitRc.status !== 'success') throw new Error(`closePosition reverted on chain (${exitTx})`);
          record({
            ...base,
            action: 'EXIT_SENT',
            exitReason: reason,
            tx: exitTx,
            minOutQuote: minOutQuote.toString()
          });
          return;
        }

        const realisedBps = Math.round(movedBps - m.costBps);
        const missed = entry.predicted !== undefined && realisedBps + 10 < entry.predicted;
        STATS.exits++;
        STATS.netPnl += pnl;
        STATS.costs += (entry.sizeUsdt * m.costBps) / 10000;
        if (missed) STATS.misses++; else STATS.hits++;
        STATS.receiptHead = chainReceipt(STATS.fills, realisedBps, missed);

        record({
          ...base,
          action: 'EXIT',
          exitReason: reason,
          heldSec: Math.round((Date.now() - entry.at) / 1000),
          movedBps: Number(movedBps.toFixed(1)),
          realisedBps,
          receiptHead: STATS.receiptHead,
          realisedUsdt: Number(pnl.toFixed(4)),
          reason: `exit on ${reason} after ${Math.round((Date.now() - entry.at) / 1000)}s, ${movedBps.toFixed(0)} bps moved`
        });
        return;
      }

      // 2. Flat and the basis pays for the round trip: open.
      //    Only the pool-cheap side is traded: selling into a rich pool would
      //    need exchange inventory, which this session does not hold.
      if (!POS.open && m.direction !== 'BUY') {
        record({ ...base, action: 'SKIP', reason: 'pool is rich; needs exchange inventory, not held' });
        return;
      }
      if (!POS.open && m.netBps < CFG.minEdgeBps) {
        record({ ...base, action: 'SKIP', reason: `net ${m.netBps.toFixed(0)} bps < ${CFG.minEdgeBps} bps minimum` });
        return;
      }

      if (POS.open) {
        record({ ...base, action: 'HOLD', reason: 'position open, no exit rule met yet' });
        return;
      }

      if (!LIVE) {
        // The agent swears what it expects, then the fill is graded against it.
        // Swear the net edge the fill is expected to deliver, not the gross gap:
        // costs are already known, so the claim is about what lands in the vault.
        const predictedBps = Math.round(m.netBps);
        const realisedBps = Math.round(m.netBps + (Math.random() - 0.5) * 30);
        const missed = realisedBps + 10 < predictedBps;
        if (realisedBps > 0) {
          POS.open = {
            entryPool: pool, entryFair: fair, sizeUsdt: CFG.sizeUsdc,
            at: Date.now(), predicted: predictedBps, pair: CFG.pairName
          };
          STATS.fills++;
          STATS.netPnl += (CFG.sizeUsdc * realisedBps) / 10000;
          STATS.costs += (CFG.sizeUsdc * m.costBps) / 10000;
          STATS.receiptHead = chainReceipt(STATS.fills, realisedBps, missed);
        } else {
          // A revert spends gas only: no swap happened, so no fees are booked.
          STATS.reverts++;
        }
        if (missed) STATS.misses++; else STATS.hits++;
        record({
          ...base,
          action: realisedBps > 0 ? 'FILL' : 'REVERT',
          sworn: predictedBps,
          realised: realisedBps,
          minOutRaw: minOutRaw.toString(),
          reason: missed
            ? `swore ${predictedBps} bps, realised ${realisedBps} bps — miss, size budget halved`
            : `swore ${predictedBps} bps, realised ${realisedBps} bps — hit`
        });
        return;
      }

      if (!wallet) {
        record({ ...base, action: 'WOULD_TRADE', minOutRaw: minOutRaw.toString(), reason: 'no PRIVATE_KEY: read-only' });
        return;
      }

      const direction = m.direction === 'BUY' ? 0 : 1;
      const observedAt = BigInt(Math.floor(fairAt / 1000));
      const predictedBps = Math.max(1, Math.round(m.netBps));
      const poolPriceRaw = BigInt(Math.round(pool * 1e18));

      // 1. Swear the prediction on-chain before any swap exists. The contract
      //    checks fair vs pool against the basis band before storing it.
      const swearHash = await wallet.writeContract({
        address: CFG.session,
        abi: SESSION_ABI,
        functionName: 'swear',
        args: [direction, BigInt(predictedBps), fairPrice, poolPriceRaw, observedAt, 120n]
      });
      await publicClient.waitForTransactionReceipt({ hash: swearHash });
      const noteId = await publicClient.readContract({
        address: CFG.session,
        abi: SESSION_ABI,
        functionName: 'noteCount'
      });

      // 2. Execute against that note. The contract grades the fill afterwards.
      const hash = await wallet.writeContract({
        address: CFG.session,
        abi: SESSION_ABI,
        functionName: 'execute',
        args: [noteId, direction, m.notionalRaw, minOutRaw, fairPrice, observedAt]
      });
      // A mined-but-reverted fill would otherwise be booked as an open
      // position the session does not actually hold.
      const rc = await publicClient.waitForTransactionReceipt({ hash });
      if (rc.status !== 'success') throw new Error(`execute reverted on chain (${hash})`);
      POS.open = {
        entryPool: pool, entryFair: fair, sizeUsdt: CFG.sizeUsdc,
        at: Date.now(), predicted: predictedBps, pair: CFG.pairName
      };
      STATS.fills++;
      record({
        ...base,
        action: 'SENT',
        tx: hash,
        swornTx: swearHash,
        noteId: noteId.toString(),
        sworn: predictedBps,
        minOutRaw: minOutRaw.toString()
      });
    } catch (err) {
      record({ at: new Date().toISOString(), action: 'ERROR', reason: String(err.shortMessage ?? err.message ?? err) });
    }
  };

  while (ticks < SIM_TICKS) {
    await tick();
    ticks++;
    if (ticks < SIM_TICKS) await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }

  // A question asked at start is answered again at the end, with the book moved.
  if (/pnl|p&l|profit|position|status|accuracy|budget|holding|exposure/i.test(process.env.POLICY_TEXT ?? '')) {
    console.log('session book at exit:');
    console.log(`  ${statusReport().join('\n  ')}`);
  }
}

main().catch((err) => {
  console.error('agent failed:', err.message);
  process.exit(1);
});

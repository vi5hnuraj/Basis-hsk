#!/usr/bin/env node
/**
 * Reference-market keeper for the HSKChain Testnet deployment.
 *
 * HSKSwap has no testnet pool, so BASIS runs against a reference venue whose
 * router writes the post-trade price back into the pool. This keeper does what
 * other traders do on a live pool: when the pool price drifts away from the
 * exchange price, it rebalances the venue toward the market, so a spread the
 * agent entered can actually converge while it holds.
 *
 *   RPC_URL=https://testnet.hsk.xyz \
 *   ROUTER_ADDRESS=0x… \
 *   PRIVATE_KEY=…            # must be the router's keeper (the agent wallet)
 *   FAIR_PRICE_URL=https://api.mexc.com/api/v3/ticker/price?symbol=HSKUSDT \
 *   KEEPER_EDGE_BPS=4 \
 *     node keeper.mjs
 */
import { createPublicClient, createWalletClient, http, parseAbi, formatUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const RPC_URL = process.env.RPC_URL ?? 'https://testnet.hsk.xyz';
const ROUTER = process.env.ROUTER_ADDRESS;
const KEY = process.env.PRIVATE_KEY;
const FAIR_URL = process.env.FAIR_PRICE_URL ??
  'https://api-glb.hashkey.com/quote/v1/ticker/price?symbol=HSKUSDT';
const EDGE_BPS = Number(process.env.KEEPER_EDGE_BPS ?? 4);
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? 8000);
const MIN_MOVE_BPS = Number(process.env.MIN_MOVE_BPS ?? 2);
// Optional: open with a stale venue (a big sell left the pool under the
// exchange), hold it long enough for the agent to see it, then track market.
const SEED_STALE_BPS = Number(process.env.SEED_STALE_BPS ?? 0);
const SEED_HOLD_MS = Number(process.env.SEED_HOLD_MS ?? 20000);
let seededAt = 0;

if (!ROUTER) {
  console.error('ROUTER_ADDRESS is required');
  process.exit(1);
}
if (!KEY) {
  console.error('PRIVATE_KEY is required (the router keeper)');
  process.exit(1);
}

const ROUTER_ABI = parseAbi([
  'function markPrice() view returns (uint256)',
  'function rebalanceToPrice(uint256 targetPrice1e18)',
  'function keeper() view returns (address)'
]);

const publicClient = createPublicClient({ transport: http(RPC_URL) });
const account = privateKeyToAccount(KEY);
const wallet = createWalletClient({ account, transport: http(RPC_URL) });

async function fairPrice() {
  const res = await fetch(FAIR_URL, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`price endpoint ${res.status}`);
  const body = await res.json();
  // HashKey Exchange answers with [{ s, p }], most others with { price }.
  const raw = body.price ?? body.last ?? body.data?.price ?? body.data?.last ??
    body[0]?.p ?? body[0]?.price ?? body.data?.[0]?.p ?? body.data?.[0]?.price;
  const fair = Number(raw);
  if (!Number.isFinite(fair) || fair <= 0) throw new Error('price endpoint returned no usable price');
  return fair;
}

async function tick() {
  const fair = await fairPrice();
  const poolRaw = await publicClient.readContract({ address: ROUTER, abi: ROUTER_ABI, functionName: 'markPrice' });
  const pool = Number(formatUnits(poolRaw, 18));

  // Phase 1: make the venue stale, and leave it alone while the agent looks.
  if (SEED_STALE_BPS > 0 && seededAt === 0) {
    const staleTarget = fair * (1 - SEED_STALE_BPS / 10000);
    await pushPrice(staleTarget, `seeded a ${SEED_STALE_BPS} bps stale pool`);
    seededAt = Date.now();
    return;
  }
  if (seededAt && Date.now() - seededAt < SEED_HOLD_MS) return;

  // Leave the keeper a few bps, the way a competing arbitrageur would.
  const target = fair * (1 - EDGE_BPS / 10000);
  const moveBps = ((target - pool) / pool) * 10000;

  if (Math.abs(moveBps) < MIN_MOVE_BPS) return;

  await pushPrice(target, `${moveBps > 0 ? '+' : ''}${moveBps.toFixed(0)} bps`);
}

async function pushPrice(target, note) {
  const targetRaw = BigInt(Math.round(target * 1e18));
  const hash = await wallet.writeContract({
    address: ROUTER,
    abi: ROUTER_ABI,
    functionName: 'rebalanceToPrice',
    args: [targetRaw]
  });
  await publicClient.waitForTransactionReceipt({ hash });
  console.log(`${new Date().toISOString().slice(11, 19)}  pool → ${target.toFixed(5)} (${note})  ${hash}`);
}

const keeperAddr = await publicClient.readContract({ address: ROUTER, abi: ROUTER_ABI, functionName: 'keeper' });
if (keeperAddr.toLowerCase() !== account.address.toLowerCase()) {
  console.error(`this key (${account.address}) is not the router keeper (${keeperAddr})`);
  process.exit(1);
}

console.log(`keeping ${ROUTER} at the live price, edge ${EDGE_BPS} bps, every ${INTERVAL_MS / 1000}s`);

for (;;) {
  try {
    await tick();
  } catch (err) {
    console.error(`${new Date().toISOString().slice(11, 19)}  ${err.shortMessage ?? err.message}`);
  }
  await new Promise((r) => setTimeout(r, INTERVAL_MS));
}

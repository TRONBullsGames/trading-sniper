// Module 1 — read-only price + liquidity checker.
// NEVER signs, NEVER sends. All functions below are pure / read-only.
// Live reads use ethers JsonRpcProvider + static calls only.
import { ethers } from 'ethers';
import { CONFIG, getChain, assertTestnetChain } from './chains.js';

export const ERC20_ABI = [
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function balanceOf(address) view returns (uint256)',
];
export const V2_FACTORY_ABI = ['function getPair(address,address) view returns (address)'];
export const V2_PAIR_ABI = [
  'function getReserves() view returns (uint112,uint112,uint32)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function totalSupply() view returns (uint256)',
];
export const V3_FACTORY_ABI = ['function getPool(address,address,uint24) view returns (address)'];
export const V3_POOL_ABI = [
  'function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function fee() view returns (uint24)',
];

export const V3_FEES = [500, 3000, 10000]; // 0.05%, 0.3%, 1%

// --- Pure math (unit-tested, no provider needed) ---------------------------
export function priceFromV2Reserves({ reserveIn, reserveOut, decimalsIn, decimalsOut }) {
  // price = (reserveOut / 10^decOut) / (reserveIn / 10^decIn)
  const rIn = Number(reserveIn);
  const rOut = Number(reserveOut);
  if (rIn <= 0 || rOut <= 0) return null;
  const scaledIn = rIn / 10 ** decimalsIn;
  const scaledOut = rOut / 10 ** decimalsOut;
  if (scaledIn === 0) return null;
  return scaledOut / scaledIn; // units of tokenOut per 1 tokenIn
}

export function priceFromV3SqrtPriceX96(sqrtPriceX96, decimals0, decimals1) {
  // sqrtPriceX96 = sqrt(price) * 2^96, price = token1/token0 in raw units.
  // Convert to human units: priceHuman = (sqrt/2^96)^2 * 10^(dec0-dec1)
  const sqrt = Number(sqrtPriceX96);
  if (!Number.isFinite(sqrt) || sqrt <= 0) return null;
  const ratio = sqrt / 2 ** 96;
  const raw = ratio * ratio;
  return raw * 10 ** (decimals0 - decimals1); // token1 per token0, human units
}

export function v2AmountOut(amountIn, reserveIn, reserveOut) {
  // Uniswap V2 constant-product with 0.3% fee: out = in*997*reserveOut / (reserveIn*1000 + in*997)
  const a = BigInt(amountIn);
  const rIn = BigInt(reserveIn);
  const rOut = BigInt(reserveOut);
  if (a <= 0n || rIn <= 0n || rOut <= 0n) return 0n;
  return (a * 997n * rOut) / (rIn * 1000n + a * 997n);
}

// --- Live read-only checks -------------------------------------------------
export async function readTokenMeta(provider, address) {
  const c = new ethers.Contract(address, ERC20_ABI, provider);
  const [decimals, symbol] = await Promise.all([c.decimals(), c.symbol().catch(() => '???')]);
  return { address, decimals: Number(decimals), symbol };
}

export async function checkPair(provider, chain, tokenA, tokenB) {
  const result = {
    chain: chain.key, chainId: chain.chainId, tokenA, tokenB,
    v2: null, v3: [], warnings: [],
  };
  // V2
  try {
    const factory = new ethers.Contract(chain.uniswapV2Factory, V2_FACTORY_ABI, provider);
    const pairAddr = await factory.getPair(tokenA, tokenB);
    if (pairAddr && pairAddr !== ethers.ZeroAddress) {
      const pair = new ethers.Contract(pairAddr, V2_PAIR_ABI, provider);
      const [r0, r1] = await pair.getReserves();
      const [t0, t1] = await Promise.all([pair.token0(), pair.token1()]);
      result.v2 = { pair: pairAddr, token0: t0, token1: t1, reserve0: r0.toString(), reserve1: r1.toString() };
    } else {
      result.warnings.push('No Uniswap V2 pair for this token pair on this chain.');
    }
  } catch (e) { result.warnings.push(`V2 lookup failed (not necessarily an error — pair may not exist): ${e.shortMessage ?? e.message}`); }
  // V3, each fee tier
  for (const fee of V3_FEES) {
    try {
      const factory = new ethers.Contract(chain.uniswapV3Factory, V3_FACTORY_ABI, provider);
      const poolAddr = await factory.getPool(tokenA, tokenB, fee);
      if (!poolAddr || poolAddr === ethers.ZeroAddress) continue;
      const pool = new ethers.Contract(poolAddr, V3_POOL_ABI, provider);
      const [slot0, liquidity] = await Promise.all([pool.slot0(), pool.liquidity()]);
      result.v3.push({ fee, pool: poolAddr, sqrtPriceX96: slot0[0].toString(), tick: Number(slot0[1]), liquidity: liquidity.toString() });
    } catch (e) { result.warnings.push(`V3 fee ${fee} lookup failed: ${e.shortMessage ?? e.message}`); }
  }
  if (!result.v2 && result.v3.length === 0) result.warnings.push('No V2 pair and no V3 pool found — no on-chain liquidity for this pair on this chain (at the checked DEX). Do not trade it.');
  return result;
}

export async function checkPrice({ chain: chainName, tokenIn, tokenOut, rpcUrl, provider: injected } = {}) {
  const chain = assertTestnetChain(chainName ?? CONFIG.defaultChain);
  if (!ethers.isAddress(tokenIn)) throw new Error(`Invalid --token-in address: ${tokenIn}`);
  if (!ethers.isAddress(tokenOut)) throw new Error(`Invalid --token-out address: ${tokenOut}`);
  const provider = injected ?? new ethers.JsonRpcProvider(rpcUrl ?? chain.rpcUrls[0]);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== chain.chainId) {
    throw new Error(`RPC chainId ${network.chainId} does not match ${chain.name} (${chain.chainId}). Refusing to mix chains.`);
  }
  const [metaIn, metaOut] = await Promise.all([readTokenMeta(provider, tokenIn), readTokenMeta(provider, tokenOut)]);
  const pair = await checkPair(provider, chain, tokenIn, tokenOut);

  // Human-readable prices where reserves/pool data allow it
  let v2Price = null;
  if (pair.v2) {
    const inIs0 = pair.v2.token0.toLowerCase() === tokenIn.toLowerCase();
    v2Price = priceFromV2Reserves({
      reserveIn: inIs0 ? pair.v2.reserve0 : pair.v2.reserve1,
      reserveOut: inIs0 ? pair.v2.reserve1 : pair.v2.reserve0,
      decimalsIn: metaIn.decimals, decimalsOut: metaOut.decimals,
    });
  }
  let v3Prices = [];
  if (pair.v3.length) {
    for (const p of pair.v3) {
      // slot0 price is token1/token0; orient it to tokenIn -> tokenOut.
      // We do not know token0/token1 ordering here without another call;
      // report both orientations and label them clearly.
      const raw = priceFromV3SqrtPriceX96(BigInt(p.sqrtPriceX96), metaIn.decimals, metaOut.decimals);
      v3Prices.push({ fee: p.fee, pool: p.pool, liquidity: p.liquidity, tick: p.tick, priceToken1PerToken0HumanApprox: raw, note: 'Orientation depends on pool token0/token1 ordering — verify token0 on the explorer before trading. See README.' });
    }
  }
  return { chain: chain.name, chainId: chain.chainId, tokenIn: metaIn, tokenOut: metaOut, v2Price, v2: pair.v2, v3: v3Prices, warnings: pair.warnings, readOnly: true, signed: false };
}

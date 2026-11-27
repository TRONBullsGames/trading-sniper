// Testnet allowlist + mainnet refusal. Pure logic, no network, fully unit-tested.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const CONFIG = JSON.parse(readFileSync(join(__dirname, '..', 'config.json'), 'utf8'));

export function getChain(nameOrId) {
  const key = String(nameOrId ?? '').toLowerCase();
  if (CONFIG.chains[key]) return { key, ...CONFIG.chains[key] };
  for (const [k, v] of Object.entries(CONFIG.chains)) {
    if (String(v.chainId) === key) return { key: k, ...v };
  }
  return null;
}

export function assertTestnetChain(nameOrId) {
  const chain = getChain(nameOrId);
  if (!chain) {
    throw new Error(
      `Unknown / not-allowed chain: ${nameOrId}. Allowed testnets only: ${CONFIG.allowedChains.join(', ')}`
    );
  }
  if (CONFIG.refusedChainIds.includes(chain.chainId)) {
    throw new Error(`MAINNET REFUSED: chainId ${chain.chainId} is a mainnet chain. This tool is testnet-only.`);
  }
  return chain;
}

export function assertNotMainnetChainId(chainId) {
  const id = Number(chainId);
  if (CONFIG.refusedChainIds.includes(id)) {
    throw new Error(`MAINNET REFUSED: chainId ${id} is a mainnet chain. This tool is testnet-only.`);
  }
  const known = Object.values(CONFIG.chains).some((c) => c.chainId === id);
  if (!known) throw new Error(`Unknown chainId ${id}. Allowed testnets only: ${CONFIG.allowedChains.join(', ')}`);
  return id;
}

// --- Trade limits ---------------------------------------------------------
export function parseEthAmount(amountStr) {
  const n = Number(amountStr);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid amount: ${amountStr} (must be a positive number, in ETH/native units)`);
  return n;
}

export function validateTrade({ amountEth, slippagePct, maxSizeEth }) {
  const max = maxSizeEth ?? Number(CONFIG.defaultMaxSizeEth);
  const absoluteMax = Number(CONFIG.absoluteMaxSizeEth);
  const slippage = slippagePct ?? Number(CONFIG.defaultSlippagePct);
  if (!Number.isFinite(amountEth) || amountEth <= 0) throw new Error('Amount must be > 0');
  if (amountEth > max) throw new Error(`Amount ${amountEth} ETH exceeds configured max size ${max} ETH (use --max-size only to lower it, never above absolute max ${absoluteMax} ETH)`);
  if (amountEth > absoluteMax) throw new Error(`Amount ${amountEth} ETH exceeds absolute max ${absoluteMax} ETH`);
  if (!Number.isFinite(slippage) || slippage <= 0 || slippage > Number(CONFIG.maxSlippagePct)) {
    throw new Error(`Slippage ${slippage}% out of range: must be > 0 and <= ${CONFIG.maxSlippagePct}%`);
  }
  return { amountEth, slippagePct: slippage, maxSizeEth: max };
}

export function amountOutMin(amountOut, slippagePct) {
  // amountOut is a bigint (raw token units); returns bigint floor(amountOut * (100-slippage)/100)
  const out = BigInt(amountOut);
  const bps = BigInt(Math.round((100 - slippagePct) * 100)); // slippage in hundredths of a percent
  return (out * bps) / 10000n;
}

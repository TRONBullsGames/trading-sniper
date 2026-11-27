import test from 'node:test';
import assert from 'node:assert/strict';
import { assertTestnetChain, assertNotMainnetChainId, validateTrade, amountOutMin, getChain } from '../src/chains.js';
import { buildSwapTx, executeSwap } from '../src/swap.js';
import { CONFIG } from '../src/chains.js';

const WETH_SEPOLIA = CONFIG.chains.sepolia.weth;
const TOKEN = '0x0000000000000000000000000000000000000001'; // syntactically valid, used only for dry-run encoding

test('mainnet refusal: chainId 1, 8453, 42161, 10 all refused', () => {
  for (const id of [1, 10, 8453, 42161, 137, 56]) assert.throws(() => assertNotMainnetChainId(id), /MAINNET REFUSED/);
});
test('mainnet refusal: unknown chain name refused', () => {
  assert.throws(() => assertTestnetChain('ethereum'), /not-allowed/);
  assert.throws(() => assertTestnetChain('mainnet'), /not-allowed/);
});
test('testnet chains resolve: sepolia 11155111, base-sepolia 84532, arbitrum-sepolia 421614', () => {
  assert.equal(getChain('sepolia').chainId, 11155111);
  assert.equal(getChain('base-sepolia').chainId, 84532);
  assert.equal(getChain('arbitrum-sepolia').chainId, 421614);
  assert.equal(assertTestnetChain(11155111).key, 'sepolia');
});

test('limits: default max 0.01 ETH enforced', () => {
  assert.throws(() => validateTrade({ amountEth: 0.011, slippagePct: 1 }), /exceeds configured max/);
  assert.doesNotThrow(() => validateTrade({ amountEth: 0.01, slippagePct: 1 }));
});
test('limits: slippage above 5% refused, 0 refused', () => {
  assert.throws(() => validateTrade({ amountEth: 0.001, slippagePct: 5.01 }), /Slippage/);
  assert.throws(() => validateTrade({ amountEth: 0.001, slippagePct: 0 }), /Slippage/);
  assert.doesNotThrow(() => validateTrade({ amountEth: 0.001, slippagePct: 1 }));
});
test('limits: amountOutMin applies slippage (1% of 1000 = 990)', () => {
  assert.equal(amountOutMin(1000n, 1), 990n);
  assert.equal(amountOutMin(1000n, 5), 950n);
});

test('swap builder dry-run: WETH->token builds swapExactETHForTokens tx to V2 router, value = amount', async () => {
  const { chain, tx } = buildSwapTx({ chain: 'sepolia', tokenIn: WETH_SEPOLIA, tokenOut: TOKEN, amountEth: '0.01', slippagePct: 1, from: '0x1111111111111111111111111111111111111111' });
  assert.equal(chain.chainId, 11155111);
  assert.equal(tx.to.toLowerCase(), CONFIG.chains.sepolia.uniswapV2Router.toLowerCase());
  assert.equal(tx.value, (10n ** 16n).toString()); // 0.01 ETH
  assert.equal(tx.chainId, 11155111);
  assert.ok(tx.data.startsWith('0x'), 'calldata present');
  // swapExactETHForTokens selector 0x7ff36ab5
  assert.ok(tx.data.startsWith('0x7ff36ab5'), `unexpected selector: ${tx.data.slice(0, 10)}`);
});

test('swap builder: mainnet chain refused even in dry-run', () => {
  assert.throws(() => buildSwapTx({ chain: 'ethereum', tokenIn: WETH_SEPOLIA, tokenOut: TOKEN, amountEth: '0.01' }), /not-allowed|MAINNET/);
});
test('swap builder: oversize amount refused', () => {
  assert.throws(() => buildSwapTx({ chain: 'sepolia', tokenIn: WETH_SEPOLIA, tokenOut: TOKEN, amountEth: '1' }), /exceeds/);
});
test('swap builder: invalid token address refused', () => {
  assert.throws(() => buildSwapTx({ chain: 'sepolia', tokenIn: 'not-an-address', tokenOut: TOKEN, amountEth: '0.01' }), /Invalid/);
});

test('executeSwap dry-run (default): returns mode dry-run, signed=false, broadcast=false', async () => {
  const r = await executeSwap({ chain: 'sepolia', tokenIn: WETH_SEPOLIA, tokenOut: TOKEN, amountEth: '0.005', from: '0x1111111111111111111111111111111111111111' });
  assert.equal(r.mode, 'dry-run');
  assert.equal(r.signed, false);
  assert.equal(r.broadcast, false);
  assert.equal(r.tx.chainId, 11155111);
});
test('executeSwap broadcast without --approve is refused', async () => {
  await assert.rejects(() => executeSwap({ chain: 'sepolia', tokenIn: WETH_SEPOLIA, tokenOut: TOKEN, amountEth: '0.005', broadcast: true, approve: false }), /--approve is required/);
});
test('executeSwap broadcast with --approve but no key is refused (no key in env in tests)', async () => {
  const saved = process.env.TESTNET_PRIVATE_KEY;
  delete process.env.TESTNET_PRIVATE_KEY;
  try {
    await assert.rejects(() => executeSwap({ chain: 'sepolia', tokenIn: WETH_SEPOLIA, tokenOut: TOKEN, amountEth: '0.005', broadcast: true, approve: true }), /no signing key/);
  } finally { if (saved !== undefined) process.env.TESTNET_PRIVATE_KEY = saved; }
});

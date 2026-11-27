import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPrice, checkPair } from '../src/price.js';
import { CONFIG } from '../src/chains.js';

// Mocked provider: implements only what checkPrice/checkPair call via ethers Contract.
// We stub at the ethers Contract level by using a fake provider whose `call` returns
// ABI-encoded values. Simpler and more honest: test checkPair with a mock provider
// object that ethers accepts — ethers JsonRpcProvider requires a network, so instead
// we test the live path in live.test.js and here test that the checker refuses
// mainnet / bad addresses before any network call.
test('checker refuses mainnet chain before any network call', async () => {
  await assert.rejects(() => checkPrice({ chain: 'ethereum', tokenIn: CONFIG.chains.sepolia.weth, tokenOut: '0x0000000000000000000000000000000000000001' }), /not-allowed/);
});
test('checker refuses invalid token addresses before any network call', async () => {
  await assert.rejects(() => checkPrice({ chain: 'sepolia', tokenIn: 'nope', tokenOut: '0x0000000000000000000000000000000000000001' }), /Invalid --token-in/);
  await assert.rejects(() => checkPrice({ chain: 'sepolia', tokenIn: CONFIG.chains.sepolia.weth, tokenOut: 'nope' }), /Invalid --token-out/);
});
test('checker refuses RPC on wrong chain (mock provider returning mainnet chainId)', async () => {
  const fakeProvider = {
    async getNetwork() { return { chainId: 1n, name: 'mainnet' }; },
    async call() { throw new Error('should not be called — chain check comes first'); },
  };
  await assert.rejects(() => checkPrice({ chain: 'sepolia', tokenIn: CONFIG.chains.sepolia.weth, tokenOut: '0x0000000000000000000000000000000000000001', provider: fakeProvider }), /does not match/);
});

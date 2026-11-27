import test from 'node:test';
import assert from 'node:assert/strict';
import { priceFromV2Reserves, priceFromV3SqrtPriceX96, v2AmountOut } from '../src/price.js';

test('V2 price: 10 ETH / 20000 USDC-style reserves => 2000 per ETH', () => {
  const p = priceFromV2Reserves({ reserveIn: 10n * 10n ** 18n, reserveOut: 20000n * 10n ** 6n, decimalsIn: 18, decimalsOut: 6 });
  assert.ok(Math.abs(p - 2000) < 1e-6, `got ${p}`);
});
test('V2 price: zero reserves => null, not Infinity', () => {
  assert.equal(priceFromV2Reserves({ reserveIn: 0n, reserveOut: 100n, decimalsIn: 18, decimalsOut: 18 }), null);
});
test('V3 sqrtPrice: price 1 (equal decimals) when sqrtPriceX96 = 2^96', () => {
  const p = priceFromV3SqrtPriceX96(2n ** 96n, 18, 18);
  assert.ok(Math.abs(p - 1) < 1e-9, `got ${p}`);
});
test('V3 sqrtPrice: sqrt 2x => price 4x', () => {
  const p = priceFromV3SqrtPriceX96(2n ** 97n, 18, 18);
  assert.ok(Math.abs(p - 4) < 1e-9, `got ${p}`);
});
test('V2 amountOut: 1 ETH into 10 ETH / 20000 token pool is < 2000 and > 0 (fee + slippage)', () => {
  const out = v2AmountOut(10n ** 18n, 10n * 10n ** 18n, 20000n * 10n ** 18n);
  assert.ok(out > 0n && out < 20000n * 10n ** 18n);
  // ~1813 tokens expected for 1/10 of pool with 0.3% fee
  const human = Number(out) / 1e18;
  assert.ok(human > 1700 && human < 1900, `got ${human}`);
});
test('V2 amountOut: zero input/reserve => 0', () => {
  assert.equal(v2AmountOut(0n, 100n, 100n), 0n);
  assert.equal(v2AmountOut(100n, 0n, 100n), 0n);
});

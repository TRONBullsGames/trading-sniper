#!/usr/bin/env node
// Read-only checker CLI. Never signs or sends anything.
import { checkPrice } from './price.js';
import { CONFIG } from './chains.js';

function usage() {
  console.log(`sniper-check — read-only price + liquidity checker (testnet only, never signs)

Usage:
  node src/checker.js --chain sepolia --token-in <addr> --token-out <addr> [--rpc <url>]
  node src/checker.js --chain base-sepolia --token-in <WETH> --token-out <TOKEN>

Chains: ${CONFIG.allowedChains.join(', ')}  (default: ${CONFIG.defaultChain})
Example WETH addresses are in config.json. Token addresses must be checksummed/valid hex addresses.
Output is JSON. Exit code 0 = check completed (even if no liquidity — see warnings); non-zero = bad input / RPC mismatch.`);
}

function parse(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') o.help = true;
    else if (a.startsWith('--')) o[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv[++i];
    else throw new Error(`Unexpected argument: ${a}`);
  }
  return o;
}

const args = parse(process.argv.slice(2));
if (args.help) { usage(); process.exit(0); }
if (!args.tokenIn || !args.tokenOut) { usage(); console.error('\nError: --token-in and --token-out are required.'); process.exit(2); }
try {
  const result = await checkPrice({ chain: args.chain, tokenIn: args.tokenIn, tokenOut: args.tokenOut, rpcUrl: args.rpc });
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}

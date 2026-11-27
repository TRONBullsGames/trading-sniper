#!/usr/bin/env node
// Swap executor CLI. DEFAULT IS DRY-RUN (--no-broadcast behaviour).
// Broadcast requires BOTH --broadcast AND --approve, plus TESTNET_PRIVATE_KEY.
import { executeSwap, parseArgs } from './swap.js';
import { CONFIG } from './chains.js';

function usage() {
  console.log(`sniper-swap — testnet swap builder / executor (default: DRY-RUN, nothing sent)

Usage (dry-run, default):
  node src/cli.js --chain sepolia --token-in <WETH> --token-out <TOKEN> --amount 0.01 [--slippage 1] [--from 0x...]

To actually broadcast on a testnet (after reviewing the dry-run):
  TESTNET_PRIVATE_KEY='<testnet burner key only>' node src/cli.js --chain sepolia \\
    --token-in <WETH> --token-out <TOKEN> --amount 0.01 --broadcast --approve

Flags:
  --chain sepolia|base-sepolia|arbitrum-sepolia   (default: ${CONFIG.defaultChain})
  --token-in, --token-out   token contract addresses (use WETH address for native ETH in)
  --amount                  ETH/native units, default max ${CONFIG.defaultMaxSizeEth} (absolute max ${CONFIG.absoluteMaxSizeEth})
  --slippage                percent, default ${CONFIG.defaultSlippagePct}, max ${CONFIG.maxSlippagePct}
  --max-size                lower the per-trade cap for this run (cannot raise above absolute max)
  --from                    recipient address (dry-run only; broadcast uses the signer address)
  --no-broadcast            explicit dry-run (default behaviour anyway)
  --broadcast               send the tx — requires --approve AND TESTNET_PRIVATE_KEY
  --approve                 required on every broadcast/signature; confirms you reviewed the dry-run
  --quote-out               optional raw amountOut (from getAmountsOut / checker) to set amountOutMin

Mainnet chain IDs are refused outright. No private key is ever accepted as a CLI argument.`);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) { usage(); process.exit(0); }
if (!args.tokenIn || !args.tokenOut || !args.amount) {
  usage();
  console.error('\nError: --token-in, --token-out and --amount are required.');
  process.exit(2);
}
try {
  const result = await executeSwap({
    chain: args.chain,
    tokenIn: args.tokenIn,
    tokenOut: args.tokenOut,
    amountEth: args.amount,
    slippagePct: args.slippage !== undefined ? Number(args.slippage) : undefined,
    maxSizeEth: args.maxSize !== undefined ? Number(args.maxSize) : undefined,
    from: args.from,
    approve: args.approve,
    broadcast: args.broadcast,
    noBroadcast: args.noBroadcast,
    quoteOut: args.quoteOut,
  });
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}

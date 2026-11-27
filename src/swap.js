// Module 2 — testnet swap executor.
// DEFAULT IS DRY-RUN: builds the exact unsigned transaction and prints it.
// It NEVER broadcasts unless BOTH --broadcast AND --approve are given,
// and it NEVER signs/broadcasts without a private key supplied ONLY via
// the TESTNET_PRIVATE_KEY environment variable (never a CLI arg, never logged).
// Mainnet chain IDs are refused outright (see chains.js).
import { ethers } from 'ethers';
import { CONFIG, assertTestnetChain, assertNotMainnetChainId, validateTrade, amountOutMin, parseEthAmount } from './chains.js';

export const V2_ROUTER_ABI = [
  'function swapExactETHForTokens(uint256,address[],address,uint256) payable returns (uint256[])',
  'function swapExactTokensForETH(uint256,uint256,address[],address,uint256) returns (uint256[])',
  'function swapExactTokensForTokens(uint256,uint256,address[],address,uint256) returns (uint256[])',
  'function getAmountsOut(uint256,address[]) view returns (uint256[])',
];

export function buildSwapTx({ chain: chainName, tokenIn, tokenOut, amountEth, slippagePct, maxSizeEth, from, deadlineMinutes, quoteAmountOut }) {
  const chain = assertTestnetChain(chainName ?? CONFIG.defaultChain);
  if (!ethers.isAddress(tokenIn)) throw new Error(`Invalid --token-in address: ${tokenIn}`);
  if (!ethers.isAddress(tokenOut)) throw new Error(`Invalid --token-out address: ${tokenOut}`);
  if (from && !ethers.isAddress(from)) throw new Error(`Invalid --from address: ${from}`);
  const amount = parseEthAmount(amountEth);
  const limits = validateTrade({ amountEth: amount, slippagePct, maxSizeEth });
  const deadline = BigInt(Math.floor(Date.now() / 1000) + (deadlineMinutes ?? Number(CONFIG.defaultDeadlineMinutes)) * 60);
  const router = new ethers.Interface(V2_ROUTER_ABI);
  const recipient = from ?? ethers.ZeroAddress; // dry-run placeholder; real recipient is the signer address at broadcast time
  const isNativeIn = tokenIn.toLowerCase() === chain.weth.toLowerCase();
  // Note: native-ETH swaps go through WETH in the path; tokenIn == WETH means "pay ETH".
  const path = isNativeIn ? [chain.weth, tokenOut] : [tokenIn, tokenOut];
  const value = ethers.parseEther(String(amount));
  let data; let minOut = 0n;
  if (quoteAmountOut !== undefined && quoteAmountOut !== null) {
    minOut = amountOutMin(BigInt(quoteAmountOut), limits.slippagePct);
  }
  if (isNativeIn) {
    data = router.encodeFunctionData('swapExactETHForTokens', [minOut, path, recipient, deadline]);
  } else if (tokenOut.toLowerCase() === chain.weth.toLowerCase()) {
    data = router.encodeFunctionData('swapExactTokensForETH', [value, minOut, path, recipient, deadline]);
  } else {
    data = router.encodeFunctionData('swapExactTokensForTokens', [value, minOut, path, recipient, deadline]);
  }
  const tx = {
    to: chain.uniswapV2Router,
    from: recipient,
    value: isNativeIn ? value.toString() : '0',
    data,
    chainId: chain.chainId,
    deadline: deadline.toString(),
    path,
    amountInEth: String(amount),
    slippagePct: limits.slippagePct,
    maxSizeEth: limits.maxSizeEth,
    amountOutMin: minOut.toString(),
    dex: 'uniswap-v2-router',
    note: 'DRY-RUN unsigned transaction. Not broadcast. ERC20->* swaps also need a separate ERC20 approve() tx first (not included here) — see README.',
  };
  return { chain, tx };
}

export async function executeSwap(opts) {
  // opts: { chain, tokenIn, tokenOut, amountEth, slippagePct, maxSizeEth, from, approve, broadcast, noBroadcast, rpcUrl, provider, wallet }
  const { broadcast, approve, noBroadcast } = opts;
  const wantBroadcast = broadcast === true && noBroadcast !== true;
  if (wantBroadcast && !approve) {
    throw new Error('Refusing to broadcast: --approve is required on every signature/broadcast. Re-run with --approve (after reviewing the dry-run output).');
  }
  if (wantBroadcast && !process.env.TESTNET_PRIVATE_KEY && !opts.wallet) {
    throw new Error('Refusing to broadcast: no signing key. Set TESTNET_PRIVATE_KEY env var (testnet burner key only, never mainnet, never paste it in chat/logs).');
  }
  const { chain, tx } = buildSwapTx(opts);
  if (!wantBroadcast) {
    return { mode: 'dry-run', broadcast: false, signed: false, chain: chain.name, chainId: chain.chainId, tx, warning: 'Dry run only — nothing was signed or sent. Add --broadcast --approve to send (testnet only).' };
  }
  // --- Broadcast path (testnet only, --approve already checked) ---
  assertNotMainnetChainId(chain.chainId);
  const provider = opts.provider ?? new ethers.JsonRpcProvider(opts.rpcUrl ?? chain.rpcUrls[0]);
  const network = await provider.getNetwork();
  assertNotMainnetChainId(Number(network.chainId));
  if (Number(network.chainId) !== chain.chainId) throw new Error(`RPC chainId ${network.chainId} does not match ${chain.name} (${chain.chainId}).`);
  const wallet = opts.wallet ?? new ethers.Wallet(process.env.TESTNET_PRIVATE_KEY, provider);
  const from = await wallet.getAddress();
  // Rebuild with the real recipient
  const rebuilt = buildSwapTx({ ...opts, from });
  const populated = { ...rebuilt.tx, from, value: BigInt(rebuilt.tx.value), chainId: chain.chainId };
  delete populated.deadline; delete populated.path; delete populated.amountInEth; delete populated.slippagePct; delete populated.maxSizeEth; delete populated.amountOutMin; delete populated.dex; delete populated.note;
  const sent = await wallet.sendTransaction(populated);
  return { mode: 'broadcast', broadcast: true, signed: true, chain: chain.name, chainId: chain.chainId, txHash: sent.hash, tx: rebuilt.tx, explorer: `${chain.explorer}/tx/${sent.hash}` };
}

export function parseArgs(argv) {
  const out = { approve: false, broadcast: false, noBroadcast: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--approve') out.approve = true;
    else if (a === '--broadcast') out.broadcast = true;
    else if (a === '--no-broadcast') out.noBroadcast = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a.startsWith('--')) out[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = next();
    else throw new Error(`Unexpected argument: ${a}`);
  }
  return out;
}

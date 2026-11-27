# Trading / Sniper Tool — testnet only (code only, no deploy)

Status: **Built, tests run locally — see Test results below. No contract deployed, nothing signed, no funds moved, nothing published.**

Built for Tron (TRONBulls) as item 1 of `Build-plan-mainnet-testnet.md`. The user had not answered chain / DEX / max-size, so sensible testnet defaults were chosen and are documented here so they can be changed deliberately.

## What it is

- **Module 1 — read-only price + liquidity checker** (`src/price.js`, CLI `src/checker.js`)
  - Reads ERC-20 metadata, Uniswap V2 pair reserves (`getPair` / `getReserves`) and Uniswap V3 pools (`getPool` / `slot0` / `liquidity`) for fee tiers 0.05% / 0.3% / 1%.
  - Reports a V2 price and V3 pool data, or honestly reports **no liquidity** if no pair/pool exists. It never invents a price.
  - **Never signs, never sends.** Only `eth_call`-style reads via `ethers.JsonRpcProvider`.
- **Module 2 — testnet swap executor** (`src/swap.js`, CLI `src/cli.js`)
  - Builds a Uniswap V2 Router `swapExactETHForTokens` / `swapExactTokensForETH` / `swapExactTokensForTokens` transaction.
  - **Default is dry-run (`--no-broadcast` behaviour):** builds and prints the exact unsigned transaction (to, value, calldata, chainId, deadline, amountOutMin) and sends nothing.
  - Broadcast requires **both** `--broadcast` **and** `--approve`, plus a key supplied **only** via the `TESTNET_PRIVATE_KEY` environment variable. A private key is never accepted as a CLI argument and is never logged.
  - **Mainnet is refused outright** — any mainnet chain ID (1, 10, 8453, 42161, 137, 56, …) or any chain not on the testnet allowlist throws before any network call.

No wash-trading, no fake volume. There is no volume-generation, spoofing, or multi-wallet behaviour in this tool.

## Chosen defaults (change these in `config.json`)

| Choice | Default | Why |
|---|---|---|
| Default chain | **Sepolia** (`11155111`) | Most widely supported testnet, most faucet / DEX coverage |
| Other allowed chains | Base Sepolia (`84532`), Arbitrum Sepolia (`421614`) | Per plan file |
| DEX | **Uniswap V2 Router** (`0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D`), V2 Factory `0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f`, V3 Factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` | Simplest deterministic calldata; V3 is also read by the checker. Verify every address on the chain explorer before any broadcast — a wrong router is a failed/misdirected tx |
| RPCs | PublicNode / official public RPCs per chain (see `config.json`) | No API key needed; replace with your own RPC (e.g. Alchemy/Infura) for reliability |
| Max testnet trade size | **0.01 ETH** default, **0.05 ETH absolute max** (hard cap in code) | Small on purpose; `--max-size` can only *lower* the per-run cap |
| Slippage | **1% default, 5% max** | |
| Deadline | 20 minutes | |
| WETH | Sepolia `0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14`; Base Sepolia `0x4200000000000000000000000000000000000006`; Arbitrum Sepolia `0x980B62Da83eFf3D4576C647993b0CaD5C31cE057F` | Verify on explorer before use |

## Install & run

```bash
cd ~/workspace/builds/trading-sniper
npm install          # ethers v6 only; no other dependencies
npm test             # node:test, see below

# 1. Read-only check (never signs) — replace TOKEN with a real testnet token address
node src/checker.js --chain sepolia \
  --token-in 0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14 \
  --token-out <TOKEN_ADDRESS>

# 2. Dry-run swap (default — nothing sent, no key needed)
node src/cli.js --chain sepolia \
  --token-in 0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14 \
  --token-out <TOKEN_ADDRESS> \
  --amount 0.01 --slippage 1 \
  --from 0x1111111111111111111111111111111111111111

# 3. Real testnet broadcast — ONLY after reviewing the dry-run, and ONLY on testnet
TESTNET_PRIVATE_KEY='<testnet burner key only>' node src/cli.js --chain sepolia \
  --token-in 0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14 \
  --token-out <TOKEN_ADDRESS> \
  --amount 0.01 --broadcast --approve
```

Notes:
- `--amount` is in ETH/native units when `--token-in` is WETH (native-ETH swap); for token→token swaps it is in `--token-in` units — check the printed `value`/`data` before approving.
- ERC20→* swaps need a separate ERC20 `approve()` for the router first. That approval tx is **not** built by this tool yet — it must be done explicitly by the user (deliberate gap, see "Still needed").
- V3 `priceToken1PerToken0HumanApprox` in checker output depends on pool token0/token1 ordering; verify token0 on the explorer before trading on a V3 price.

## Architecture

```
config.json        chains, RPCs, DEX addresses, limits (single source of truth)
src/chains.js      testnet allowlist, mainnet refusal, limit validation, amountOutMin
src/price.js       pure price math (V2 reserves, V3 sqrtPriceX96, V2 amountOut)
                   + live read-only pool/token reads
src/swap.js        pure swap-tx builder + executeSwap (dry-run default, broadcast gated)
src/checker.js     CLI for Module 1
src/cli.js         CLI for Module 2
test/price.test.js    pure-math tests (exact expected values)
test/swap.test.js     mainnet refusal, limit enforcement, dry-run encoding, --approve gating
test/checker.test.js  checker refuses mainnet / bad addresses / wrong-chain RPC before any call
test/live.test.js     live read-only Sepolia RPC check (skipped, not faked, if RPC unreachable)
```

## Test results

**Actual run on this build (2026-11-27): 22 passed, 0 failed** for the offline unit tests (`node --test test/price.test.js test/swap.test.js test/checker.test.js`, 1271 ms). The live Sepolia test was **NOT passed and NOT claimed as passed**: direct calls to the Sepolia public RPC timed out (30 s) in this sandbox and the approval for that live network check timed out unanswered — that approval is still pending and the live check must be re-run (it now skips after 10 s instead of hanging) in a session where the RPC is reachable / approved. Do not treat the live check as verified until that re-run passes.
- V2/V3 price math against hand-computed values, V2 `amountOut` with fee
- Mainnet refusal for chain IDs 1, 10, 56, 137, 8453, 42161 and for unknown/mainnet chain names
- Max-size (0.01 ETH) and slippage (≤5%) enforcement, `amountOutMin` slippage math
- Dry-run swap encoding: correct router, value = amount, `swapExactETHForTokens` selector `0x7ff36ab5`
- Broadcast without `--approve` refused; broadcast with `--approve` but no key refused
- Live read-only Sepolia check (chainId 11155111, WETH decimals 18 / symbol WETH) — skipped with a printed reason if the public RPC is unreachable in that run

## Still needed before any testnet deploy / swap

1. **User decisions (unanswered in the plan):** confirm chain (Sepolia is the default), DEX (V2 router is the default — V3 SwapRouter is not yet implemented), and max size (0.01 ETH default). Change `config.json` if you want different values.
2. **User approval:** explicit go-ahead for a testnet swap, and `--approve` on the actual broadcast run (the tool enforces this).
3. **Faucet funds:** Sepolia ETH (or Base/Arbitrum Sepolia ETH) in the burner wallet, plus a real testnet token to swap into — the checker will report "no liquidity" for pairs that do not exist on that testnet DEX, which is expected for most arbitrary tokens.
4. **Verify DEX/WETH addresses** on the chain explorer for the chosen chain before the first broadcast.
5. **ERC20 approve flow:** if swapping token→token or token→ETH, build/send an explicit ERC20 `approve(router, amount)` first (not yet in this tool).
6. **Mainnet:** explicitly out of scope. A mainnet plan must come back for approval ("mainnet OK" for this specific item) and would need a separate review — do not just add a mainnet chain ID to `config.json`.

## Safety / hard rules honoured

- No contract deployed, nothing signed on mainnet, no real funds moved, no dapp connected.
- No wallet backup, seed phrase, or private key was read or used. No secrets in code, logs, or this README.
- The running NFSW scanner was not touched.
- Nothing published to GitHub or any website.

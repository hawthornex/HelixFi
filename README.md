# HelixFi - Encrypted ETH Staking

HelixFi is a privacy-preserving ETH staking application built on Zama's FHEVM stack. Users stake ETH with the stake size
encrypted on-chain, set a lock timer, and withdraw after the lock expires. The stake amount stays private during the
lock period and is only decrypted during withdrawal with a relayer proof.

## Summary

HelixFi combines a simple staking flow with strong privacy guarantees:

- Stake amounts are stored as encrypted values (FHE) instead of cleartext.
- Time-locked positions are enforced by the smart contract.
- Withdrawals require a public decryption proof and must match the original deposit.
- The frontend drives encryption, requests decryption, and finalizes withdrawals end to end.

## Problems Solved

- **On-chain privacy**: Typical staking contracts expose deposit sizes. HelixFi encrypts stake values while preserving
  on-chain correctness.
- **Fair withdrawals**: The contract verifies that the decrypted value equals the deposited ETH.
- **Time-locked capital**: Users cannot withdraw until the unlock timestamp is reached.
- **Transparent verification**: Decryption proofs are verified on-chain, so the relayer cannot spoof values.

## Key Advantages

- **Private deposit amounts**: Encryption hides the stake size throughout the lock period.
- **Verifiable correctness**: Withdrawal proofs are checked on-chain with Zama signatures.
- **Simple user flow**: Stake, wait, request decrypt, withdraw.
- **Minimal trust assumptions**: The relayer provides proofs, but the contract enforces correctness.
- **Clear failure modes**: Explicit errors for invalid locks, missing stakes, and mismatched values.

## Core Features

- Stake ETH with encrypted value input and proof.
- One active stake per address to simplify accounting.
- Extend lock time without changing the encrypted amount.
- Request decryption only after the lock expires.
- Finalize withdrawal with a relayer proof and strict value matching.
- Read-only views that accept explicit addresses (no msg.sender in views).

## Technology Stack

Smart contracts
- Solidity 0.8.27
- Hardhat framework
- Zama FHEVM libraries (`@fhevm/solidity`)

Frontend
- React + Vite
- viem for reads
- ethers for writes
- RainbowKit for wallet connectivity
- Zama FHE/relayer client for encryption and public decryption

Tooling
- npm
- TypeScript

Design constraints
- No Tailwind CSS
- No frontend environment variables
- No frontend JSON files
- No localstorage usage
- Frontend uses Sepolia, not local networks

## How It Works

1. **Encrypt**: The frontend encrypts the stake amount using Zama FHE tools and produces an encrypted input and proof.
2. **Stake**: The user calls `stake` with encrypted input and sends matching ETH value.
3. **Lock**: The contract stores the encrypted amount and unlock timestamp.
4. **Request**: After the lock expires, the user calls `requestWithdraw` to make the encrypted amount publicly
   decryptable.
5. **Decrypt**: A relayer returns a signed decryption proof for the encrypted handle.
6. **Withdraw**: The user calls `finalizeWithdrawal` with the proof. The contract checks the proof and returns ETH.

## Smart Contract Details

Contract: `contracts/EncryptedStaking.sol`

Key behaviors:
- `stake` validates lock duration, ETH value, and encrypted input proof.
- `extendLock` adds more time to an active stake.
- `requestWithdraw` marks the stake as pending and makes it publicly decryptable.
- `finalizeWithdrawal` verifies the decryption proof and transfers ETH.
- `getStake`, `getUnlockTime`, `isWithdrawable` provide view-only state by address.

Safety checks:
- Rejects zero value or invalid lock duration.
- Enforces `uint64` maximum stake size.
- Prevents re-staking while active.
- Rejects withdrawals if the decrypted value does not match the deposited ETH.

## Frontend Details

The UI provides a full end-to-end flow:

- Wallet connect and network checks (Sepolia).
- Encryption and proof generation before staking.
- Read-only views via viem for stake status and lock times.
- Write actions via ethers for stake, extend, request, and finalize.
- ABI is embedded as a TypeScript constant to avoid JSON usage.

ABI source of truth:
- `deployments/sepolia/EncryptedStaking.json`

When the contract is redeployed, copy the new ABI and address into:
- `ui/src/config/contracts.ts`

## Project Structure

```
HelixFi/
├── contracts/               # Solidity contracts
├── deploy/                  # Deployment scripts
├── deployments/             # Deployed ABI + address artifacts
├── docs/                    # Zama references
├── tasks/                   # Hardhat tasks
├── test/                    # Contract tests
├── ui/                      # React frontend
└── hardhat.config.ts        # Hardhat config
```

## Prerequisites

- Node.js 20+
- npm
- Access to a Sepolia RPC (via INFURA_API_KEY)
- A funded Sepolia private key (PRIVATE_KEY)

## Setup

1. Install root dependencies:

   ```bash
   npm install
   ```

2. Install frontend dependencies:

   ```bash
   cd ui
   npm install
   ```

3. Ensure the root `.env` includes:

   - `INFURA_API_KEY`
   - `PRIVATE_KEY`

The deployment scripts load these values using `dotenv` in the Hardhat runtime.

## Local Development Workflow

1. Compile contracts:

   ```bash
   npm run compile
   ```

2. Run tests and tasks:

   ```bash
   npm run test
   ```

3. Deploy to a local FHEVM-ready node:

   ```bash
   npx hardhat node
   npx hardhat deploy --network localhost
   ```

4. Deploy to Sepolia after tests pass:

   ```bash
   npx hardhat deploy --network sepolia
   ```

5. Update the frontend address and ABI in `ui/src/config/contracts.ts`.

6. Start the frontend:

   ```bash
   cd ui
   npm run dev
   ```

The UI expects Sepolia and should not be configured to use local networks.

## Available Scripts

Root:
- `npm run compile`
- `npm run test`
- `npm run coverage`
- `npm run lint`
- `npm run clean`

Frontend (inside `ui`):
- `npm run dev`
- `npm run build`
- `npm run preview`

## Security and Trust Model

- The stake amount stays encrypted until withdrawal time.
- The contract verifies Zama signatures for the decrypted value.
- ETH transfers only occur after proof verification and value matching.
- The relayer provides proofs but cannot falsify stake amounts.

## Limitations

- One active stake per address.
- No partial withdrawals.
- Unlock time is strictly enforced.
- Stake amounts are capped at `uint64`.

## Future Roadmap

- Support multiple concurrent stakes per wallet.
- Add optional compounding or reward distribution.
- Improve relayer UX with batched proof requests.
- Add UI analytics for lock timelines and status history.
- Expand to additional FHEVM networks beyond Sepolia.

## License

BSD-3-Clause-Clear. See `LICENSE`.

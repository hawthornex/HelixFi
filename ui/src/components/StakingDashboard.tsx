import { useMemo, useState } from 'react';
import { useAccount, useReadContract } from 'wagmi';
import { ethers } from 'ethers';
import { CONTRACT_ADDRESS, CONTRACT_ABI } from '../config/contracts';
import { useZamaInstance } from '../hooks/useZamaInstance';
import { useEthersSigner } from '../hooks/useEthersSigner';

type StakeInfo = readonly [string, bigint, bigint, boolean, boolean];

const SECONDS_IN_DAY = 86_400n;
const PLACEHOLDER_ADDRESS = '0x0000000000000000000000000000000000000000';

const formatEth = (value?: bigint) => (value !== undefined ? Number(ethers.formatEther(value)).toFixed(4) : '0.0000');
const shorten = (value?: string) => (value ? `${value.slice(0, 10)}...${value.slice(-6)}` : '');

export function StakingDashboard() {
  const { address, isConnected } = useAccount();
  const signer = useEthersSigner();
  const { instance, isLoading: zamaLoading, error: zamaError } = useZamaInstance();
  const contractReady = CONTRACT_ADDRESS !== PLACEHOLDER_ADDRESS;

  const [amount, setAmount] = useState('0.25');
  const [lockDays, setLockDays] = useState('7');
  const [extendDays, setExtendDays] = useState('3');
  const [status, setStatus] = useState<string | null>(null);
  const [loadingAction, setLoadingAction] = useState(false);

  const {
    data: stakeData,
    refetch: refetchStake,
    isFetching,
  } = useReadContract({
    address: CONTRACT_ADDRESS as `0x${string}`,
    abi: CONTRACT_ABI,
    functionName: 'getStake',
    args: address ? [address] : undefined,
    query: {
      enabled: Boolean(address && contractReady),
      refetchInterval: 10_000,
    },
  });

  const { data: withdrawableFlag, refetch: refetchWithdrawable } = useReadContract({
    address: CONTRACT_ADDRESS as `0x${string}`,
    abi: CONTRACT_ABI,
    functionName: 'isWithdrawable',
    args: address ? [address] : undefined,
    query: {
      enabled: Boolean(address && contractReady),
      refetchInterval: 10_000,
    },
  });

  const stakeInfo = stakeData as StakeInfo | undefined;
  const encryptedHandle = stakeInfo?.[0];
  const unlockTime = stakeInfo?.[1] ?? 0n;
  const depositedValue = stakeInfo?.[2];
  const isActive = stakeInfo?.[3] ?? false;
  const pending = stakeInfo?.[4] ?? false;
  const withdrawable = Boolean(withdrawableFlag);

  const unlockCopy = useMemo(() => {
    if (!unlockTime) return 'No lock set';
    const now = Math.floor(Date.now() / 1000);
    if (BigInt(now) >= unlockTime) {
      return 'Unlocked and ready';
    }
    const secondsLeft = Number(unlockTime - BigInt(now));
    const days = Math.floor(secondsLeft / 86400);
    const hours = Math.floor((secondsLeft % 86400) / 3600);
    return `${days}d ${hours}h remaining`;
  }, [unlockTime]);

  const ensureSigner = async () => {
    const resolvedSigner = await signer;
    if (!resolvedSigner) {
      throw new Error('Connect your wallet first');
    }
    return resolvedSigner;
  };

  const handleStake = async () => {
    if (!address) {
      setStatus('Connect your wallet to start staking.');
      return;
    }
    if (!contractReady) {
      setStatus('Add the deployed contract address to enable staking.');
      return;
    }
    if (!instance) {
      setStatus('Encryption service is still initializing.');
      return;
    }
    setLoadingAction(true);
    try {
      const stakeValue = ethers.parseEther(amount || '0');
      if (stakeValue <= 0) {
        throw new Error('Enter a stake amount above 0');
      }

      const lockSeconds = BigInt(Math.floor(Number(lockDays) * Number(SECONDS_IN_DAY)));
      if (lockSeconds <= 0) {
        throw new Error('Lock duration must be at least 1 day');
      }

      const encryptedInput = instance.createEncryptedInput(CONTRACT_ADDRESS, address);
      encryptedInput.add64(stakeValue);
      const encrypted = await encryptedInput.encrypt();

      const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, await ensureSigner());
      setStatus('Submitting encrypted stake...');
      const tx = await contract.stake(encrypted.handles[0], lockSeconds, encrypted.inputProof, { value: stakeValue });
      await tx.wait();

      setStatus('Stake recorded successfully.');
      refetchStake();
      refetchWithdrawable();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Stake failed';
      setStatus(message);
    } finally {
      setLoadingAction(false);
    }
  };

  const handleExtend = async () => {
    if (!address) {
      setStatus('Connect your wallet to extend a lock.');
      return;
    }
    if (!contractReady) {
      setStatus('Add the deployed contract address to enable extensions.');
      return;
    }
    setLoadingAction(true);
    try {
      const secondsToAdd = BigInt(Math.floor(Number(extendDays) * Number(SECONDS_IN_DAY)));
      if (secondsToAdd <= 0) {
        throw new Error('Extension must be at least 1 day');
      }
      const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, await ensureSigner());
      setStatus('Extending lock...');
      const tx = await contract.extendLock(secondsToAdd);
      await tx.wait();
      setStatus('Lock updated.');
      refetchStake();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not extend lock';
      setStatus(message);
    } finally {
      setLoadingAction(false);
    }
  };

  const handleRequestWithdraw = async () => {
    if (!contractReady) {
      setStatus('Add the deployed contract address to manage withdrawals.');
      return;
    }
    setLoadingAction(true);
    try {
      const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, await ensureSigner());
      setStatus('Requesting public decryption...');
      const tx = await contract.requestWithdraw();
      await tx.wait();
      setStatus('Decryption request sent. Finalize to receive ETH.');
      refetchStake();
      refetchWithdrawable();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Request failed';
      setStatus(message);
    } finally {
      setLoadingAction(false);
    }
  };

  const handleFinalizeWithdraw = async () => {
    if (!instance) {
      setStatus('Encryption service is still initializing.');
      return;
    }
    if (!contractReady) {
      setStatus('Add the deployed contract address to manage withdrawals.');
      return;
    }
    if (!encryptedHandle) {
      setStatus('No encrypted stake to finalize.');
      return;
    }
    setLoadingAction(true);
    try {
      setStatus('Decrypting with Zama relayer...');
      const result = await instance.publicDecrypt([encryptedHandle]);
      const decryptedAmount = result.clearValues[encryptedHandle];
      const proof = result.decryptionProof;

      const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, await ensureSigner());
      const tx = await contract.finalizeWithdrawal(decryptedAmount, proof);
      await tx.wait();
      setStatus('Withdrawal finalized.');
      refetchStake();
      refetchWithdrawable();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Finalization failed';
      setStatus(message);
    } finally {
      setLoadingAction(false);
    }
  };

  const showStakeForm = isConnected && !isActive && contractReady;
  const unlockReached = withdrawable && isActive;

  return (
    <main className="staking-container">
      <section className="hero">
        <div>
          <p className="eyebrow">Zama FHE + Ethereum</p>
          <h2 className="hero-title">Stake privately. Unlock transparently.</h2>
          <p className="hero-copy">
            HelixFi encrypts your stake size on-chain using Zama&apos;s FHE stack. When your timer expires, a relayer
            proof decrypts the position so ETH can flow back to you.
          </p>
          {!contractReady ? (
            <p className="error-text" style={{ marginTop: '10px' }}>
              Contract address not set. Update ui/src/config/contracts.ts with the Sepolia deployment.
            </p>
          ) : null}
          <div className="pill-row">
            <span className="pill">Encrypted deposits</span>
            <span className="pill">On-chain decryption proof</span>
            <span className="pill">No local storage</span>
          </div>
        </div>
      </section>

      <section className="grid">
        <div className="card">
          <div className="card-header">
            <div>
              <p className="card-kicker">Stake</p>
              <h3>Open a private position</h3>
            </div>
            <span className="badge badge-live">Live on Sepolia</span>
          </div>

          <div className="form-grid">
            <label className="field">
              <span>Amount (ETH)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.25"
              />
            </label>
            <label className="field">
              <span>Lock duration (days)</span>
              <input
                type="number"
                min="1"
                step="1"
                value={lockDays}
                onChange={(e) => setLockDays(e.target.value)}
              />
            </label>
          </div>

          <button className="primary-btn" disabled={!showStakeForm || loadingAction || zamaLoading} onClick={handleStake}>
            {loadingAction ? 'Working...' : 'Encrypt & Stake'}
          </button>

          <div className="helper-row">
            {zamaLoading ? <span>Loading Zama SDK...</span> : null}
            {zamaError ? <span className="error-text">{zamaError}</span> : null}
            {status ? <span className="status-text">{status}</span> : null}
          </div>
        </div>

        <div className="card status-card">
          <div className="card-header">
            <div>
              <p className="card-kicker">Status</p>
              <h3>Stake monitor</h3>
            </div>
            <div className="status-dot">
              <span className={isActive ? 'dot dot-on' : 'dot dot-off'} />
              {isActive ? 'Active' : 'Idle'}
            </div>
          </div>

          {!contractReady ? (
            <p className="muted">Set the Sepolia contract address to load encrypted stake data.</p>
          ) : !isConnected ? (
            <p className="muted">Connect your wallet to view encrypted stake data.</p>
          ) : isFetching ? (
            <p className="muted">Fetching stake data...</p>
          ) : isActive && stakeInfo ? (
            <>
              <div className="stat-grid">
                <div>
                  <p className="label">Encrypted handle</p>
                  <p className="value monospace">{shorten(encryptedHandle)}</p>
                </div>
                <div>
                  <p className="label">Deposited</p>
                  <p className="value">{formatEth(depositedValue)} ETH</p>
                </div>
                <div>
                  <p className="label">Unlock target</p>
                  <p className="value">{unlockCopy}</p>
                </div>
                <div>
                  <p className="label">Pending decryption</p>
                  <p className="value">{pending ? 'Yes' : 'No'}</p>
                </div>
              </div>

              <div className="actions">
                <div className="inline-form">
                  <label className="field">
                    <span>Extend lock (days)</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={extendDays}
                      onChange={(e) => setExtendDays(e.target.value)}
                    />
                  </label>
                  <button
                    className="ghost-btn"
                    disabled={loadingAction || pending}
                    onClick={handleExtend}
                  >
                    Extend
                  </button>
                </div>

                <div className="action-row">
                  <button
                    className="ghost-btn"
                    disabled={loadingAction || pending || !unlockReached}
                    onClick={handleRequestWithdraw}
                  >
                    Request unlock
                  </button>
                  <button
                    className="primary-btn"
                    disabled={loadingAction || !pending}
                    onClick={handleFinalizeWithdraw}
                  >
                    Finalize & withdraw
                  </button>
                </div>
              </div>
            </>
          ) : (
            <p className="muted">No active stake found. Create one to see encrypted balances.</p>
          )}
        </div>
      </section>
    </main>
  );
}

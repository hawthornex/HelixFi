// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Encrypted ETH staking with time locks
/// @notice Records stake sizes as encrypted values and decrypts on withdrawal.
contract EncryptedStaking is ZamaEthereumConfig {
    struct StakeInfo {
        euint64 encryptedAmount;
        uint256 unlockTime;
        uint256 depositedValue;
        bool active;
        bool pending;
    }

    mapping(address => StakeInfo) private _stakes;
    mapping(bytes32 => address) private _pendingDecryptions;

    event Staked(address indexed staker, euint64 encryptedAmount, uint256 unlockTime, uint256 depositedValue);
    event WithdrawalRequested(address indexed staker, bytes32 encryptedHandle);
    event Withdrawn(address indexed staker, uint64 amount);
    event LockExtended(address indexed staker, uint256 newUnlockTime);

    error AlreadyStaked();
    error InvalidLock();
    error ZeroValue();
    error ValueMismatch();
    error NoStakeFound();
    error StakeNotReady();
    error PendingDecryption();
    error StakeTooLarge();

    /// @notice Stake ETH with an encrypted amount and a lock duration.
    /// @param encryptedAmount the encrypted stake size (wei) created off-chain
    /// @param lockDuration the number of seconds to lock the stake
    /// @param inputProof the Zama input proof for the encrypted value
    function stake(externalEuint64 encryptedAmount, uint256 lockDuration, bytes calldata inputProof) external payable {
        StakeInfo storage info = _stakes[msg.sender];
        if (info.active) {
            revert AlreadyStaked();
        }
        if (lockDuration == 0) {
            revert InvalidLock();
        }
        if (msg.value == 0) {
            revert ZeroValue();
        }
        if (msg.value > type(uint64).max) {
            revert StakeTooLarge();
        }

        euint64 stakeAmount = FHE.fromExternal(encryptedAmount, inputProof);

        // Grant ACL to contract and user so decryption and user-side reads work.
        FHE.allowThis(stakeAmount);
        FHE.allow(stakeAmount, msg.sender);

        uint256 unlockTime = block.timestamp + lockDuration;
        _stakes[msg.sender] = StakeInfo({
            encryptedAmount: stakeAmount,
            unlockTime: unlockTime,
            depositedValue: msg.value,
            active: true,
            pending: false
        });

        emit Staked(msg.sender, stakeAmount, unlockTime, msg.value);
    }

    /// @notice Extend an existing lock.
    /// @param additionalDuration seconds to add to the current unlock timestamp
    function extendLock(uint256 additionalDuration) external {
        StakeInfo storage info = _stakes[msg.sender];
        if (!info.active) {
            revert NoStakeFound();
        }
        if (info.pending) {
            revert PendingDecryption();
        }
        if (additionalDuration == 0) {
            revert InvalidLock();
        }

        info.unlockTime += additionalDuration;
        emit LockExtended(msg.sender, info.unlockTime);
    }

    /// @notice Request public decryption once the lock has expired.
    function requestWithdraw() external {
        StakeInfo storage info = _stakes[msg.sender];
        if (!info.active) {
            revert NoStakeFound();
        }
        if (info.pending) {
            revert PendingDecryption();
        }
        if (block.timestamp < info.unlockTime) {
            revert StakeNotReady();
        }

        bytes32 handle = FHE.toBytes32(info.encryptedAmount);
        _pendingDecryptions[handle] = msg.sender;
        info.pending = true;

        FHE.makePubliclyDecryptable(info.encryptedAmount);

        emit WithdrawalRequested(msg.sender, handle);
    }

    /// @notice Finalize a withdrawal with a relayer-provided proof.
    /// @param decryptedAmount the clear stake amount in wei
    /// @param decryptionProof the proof returned by the relayer public decrypt endpoint
    function finalizeWithdrawal(uint64 decryptedAmount, bytes calldata decryptionProof) external {
        StakeInfo storage info = _stakes[msg.sender];
        if (!info.active || !info.pending) {
            revert NoStakeFound();
        }

        bytes32 handle = FHE.toBytes32(info.encryptedAmount);
        if (_pendingDecryptions[handle] != msg.sender) {
            revert PendingDecryption();
        }

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = handle;
        bytes memory cleartexts = abi.encode(decryptedAmount);

        FHE.checkSignatures(handles, cleartexts, decryptionProof);

        if (decryptedAmount != info.depositedValue) {
            revert ValueMismatch();
        }

        delete _pendingDecryptions[handle];
        delete _stakes[msg.sender];

        (bool success, ) = msg.sender.call{value: decryptedAmount}("");
        require(success, "Transfer failed");

        emit Withdrawn(msg.sender, decryptedAmount);
    }

    /// @notice View a user's stake without relying on msg.sender.
    /// @param user the address to query
    /// @return encryptedAmount encrypted stake size (bytes32 handle)
    /// @return unlockTime timestamp when the stake unlocks
    /// @return depositedValue ETH supplied when staking (wei)
    /// @return active whether the stake is currently active
    /// @return pending whether a decryption request is in-flight
    function getStake(
        address user
    )
        external
        view
        returns (euint64 encryptedAmount, uint256 unlockTime, uint256 depositedValue, bool active, bool pending)
    {
        StakeInfo storage info = _stakes[user];
        return (info.encryptedAmount, info.unlockTime, info.depositedValue, info.active, info.pending);
    }

    /// @notice Returns unlock timestamp for a user.
    function getUnlockTime(address user) external view returns (uint256) {
        return _stakes[user].unlockTime;
    }

    /// @notice Checks if a user's stake can be withdrawn.
    function isWithdrawable(address user) external view returns (bool) {
        StakeInfo storage info = _stakes[user];
        if (!info.active || info.pending) {
            return false;
        }
        return block.timestamp >= info.unlockTime;
    }
}

import { expect } from "chai";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { EncryptedStaking, EncryptedStaking__factory } from "../types";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
};

async function deployFixture() {
  const factory = (await ethers.getContractFactory("EncryptedStaking")) as EncryptedStaking__factory;
  const stakingContract = (await factory.deploy()) as EncryptedStaking;
  const stakingAddress = await stakingContract.getAddress();

  return { stakingContract, stakingAddress };
}

describe("EncryptedStaking", function () {
  let signers: Signers;
  let stakingContract: EncryptedStaking;
  let stakingAddress: string;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { deployer: ethSigners[0], alice: ethSigners[1], bob: ethSigners[2] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("This hardhat test suite cannot run on Sepolia Testnet");
      this.skip();
    }

    ({ stakingContract, stakingAddress } = await deployFixture());
  });

  it("stores encrypted stake and allows user decryption", async function () {
    const lockDuration = 7 * 24 * 60 * 60;
    const stakeValue = ethers.parseEther("1");

    const encryptedStake = await fhevm
      .createEncryptedInput(stakingAddress, signers.alice.address)
      .add64(stakeValue)
      .encrypt();

    await stakingContract
      .connect(signers.alice)
      .stake(encryptedStake.handles[0], lockDuration, encryptedStake.inputProof, { value: stakeValue });

    const stakeInfo = await stakingContract.getStake(signers.alice.address);
    expect(stakeInfo[3]).to.eq(true);
    expect(stakeInfo[4]).to.eq(false);
    expect(stakeInfo[2]).to.eq(stakeValue);

    const decrypted = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      stakeInfo[0],
      stakingAddress,
      signers.alice,
    );
    expect(decrypted).to.eq(stakeValue);
    expect(stakeInfo[1]).to.be.greaterThan(0n);
  });

  it("blocks withdraw before unlock and allows after", async function () {
    const lockDuration = 3 * 24 * 60 * 60;
    const stakeValue = ethers.parseEther("0.5");

    const encryptedStake = await fhevm
      .createEncryptedInput(stakingAddress, signers.alice.address)
      .add64(stakeValue)
      .encrypt();

    await stakingContract
      .connect(signers.alice)
      .stake(encryptedStake.handles[0], lockDuration, encryptedStake.inputProof, { value: stakeValue });

    await expect(stakingContract.connect(signers.alice).requestWithdraw()).to.be.revertedWithCustomError(
      stakingContract,
      "StakeNotReady",
    );

    await time.increase(lockDuration + 1);

    const handle = (await stakingContract.getStake(signers.alice.address))[0];
    await stakingContract.connect(signers.alice).requestWithdraw();

    const publicDecryptResult = await fhevm.publicDecrypt([handle]);
    const decryptedAmount = publicDecryptResult.clearValues[handle] as bigint;
    const proof = publicDecryptResult.decryptionProof;

    await expect(() =>
      stakingContract.connect(signers.alice).finalizeWithdrawal(decryptedAmount, proof),
    ).to.changeEtherBalances([stakingContract, signers.alice], [-stakeValue, stakeValue]);

    const stakeInfo = await stakingContract.getStake(signers.alice.address);
    expect(stakeInfo[3]).to.eq(false);
  });

  it("prevents double staking and supports lock extension", async function () {
    const initialDuration = 2 * 24 * 60 * 60;
    const stakeValue = ethers.parseEther("0.2");

    const encryptedStake = await fhevm
      .createEncryptedInput(stakingAddress, signers.alice.address)
      .add64(stakeValue)
      .encrypt();

    await stakingContract
      .connect(signers.alice)
      .stake(encryptedStake.handles[0], initialDuration, encryptedStake.inputProof, { value: stakeValue });

    const initialUnlock = (await stakingContract.getStake(signers.alice.address))[1];
    const extraDuration = 24 * 60 * 60;
    await stakingContract.connect(signers.alice).extendLock(extraDuration);

    const stakeInfoAfterExtend = await stakingContract.getStake(signers.alice.address);
    expect(stakeInfoAfterExtend[1]).to.eq(initialUnlock + BigInt(extraDuration));

    const anotherEncryptedStake = await fhevm
      .createEncryptedInput(stakingAddress, signers.alice.address)
      .add64(stakeValue)
      .encrypt();

    await expect(
      stakingContract
        .connect(signers.alice)
        .stake(anotherEncryptedStake.handles[0], initialDuration, anotherEncryptedStake.inputProof, {
          value: stakeValue,
        }),
    ).to.be.revertedWithCustomError(stakingContract, "AlreadyStaked");
  });
});

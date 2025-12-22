import { FhevmType } from "@fhevm/hardhat-plugin";
import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

task("task:staking-address", "Prints the EncryptedStaking address").setAction(async function (
  _taskArguments: TaskArguments,
  hre,
) {
  const { deployments } = hre;

  const stakingDeployment = await deployments.get("EncryptedStaking");

  console.log("EncryptedStaking address is " + stakingDeployment.address);
});

task("task:stake", "Stake ETH with encrypted amount")
  .addParam("amount", "Stake amount in ETH (decimal string)")
  .addParam("duration", "Lock duration in seconds")
  .addOptionalParam("address", "Optionally specify the EncryptedStaking contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const stakeValue = ethers.parseEther(taskArguments.amount);
    const lockDuration = parseInt(taskArguments.duration, 10);
    if (!Number.isFinite(lockDuration) || lockDuration <= 0) {
      throw new Error("duration must be a positive integer (seconds)");
    }

    const stakingDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("EncryptedStaking");
    console.log(`EncryptedStaking: ${stakingDeployment.address}`);

    const [signer] = await ethers.getSigners();

    const stakingContract = await ethers.getContractAt("EncryptedStaking", stakingDeployment.address);

    const encryptedInput = await fhevm
      .createEncryptedInput(stakingDeployment.address, signer.address)
      .add64(stakeValue)
      .encrypt();

    const tx = await stakingContract
      .connect(signer)
      .stake(encryptedInput.handles[0], lockDuration, encryptedInput.inputProof, { value: stakeValue });

    console.log(`Wait for tx:${tx.hash}...`);
    const receipt = await tx.wait();
    console.log(`tx:${tx.hash} status=${receipt?.status}`);
  });

task("task:decrypt-stake", "Decrypt the encrypted stake for a user")
  .addOptionalParam("user", "User address to inspect (defaults to signer 0)")
  .addOptionalParam("address", "Optionally specify the EncryptedStaking contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const stakingDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("EncryptedStaking");
    const stakingContract = await ethers.getContractAt("EncryptedStaking", stakingDeployment.address);

    const signers = await ethers.getSigners();
    const target = taskArguments.user ?? signers[0].address;

    const stakeInfo = await stakingContract.getStake(target);
    const encryptedAmount = stakeInfo[0];
    if (!stakeInfo[3]) {
      console.log("No active stake for user");
      return;
    }

    const clearAmount = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedAmount,
      stakingDeployment.address,
      signers[0],
    );

    console.log(`Encrypted amount: ${encryptedAmount}`);
    console.log(`Clear amount (wei): ${clearAmount.toString()}`);
    console.log(`Unlock time: ${stakeInfo[1].toString()}`);
    console.log(`Deposited value: ${stakeInfo[2].toString()}`);
    console.log(`Active: ${stakeInfo[3]}`);
    console.log(`Pending decryption: ${stakeInfo[4]}`);
  });

task("task:request-withdraw", "Request public decryption for an unlocked stake")
  .addOptionalParam("address", "Optionally specify the EncryptedStaking contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments } = hre;

    const stakingDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("EncryptedStaking");
    const stakingContract = await ethers.getContractAt("EncryptedStaking", stakingDeployment.address);

    const [signer] = await ethers.getSigners();
    const tx = await stakingContract.connect(signer).requestWithdraw();
    console.log(`Wait for tx:${tx.hash}...`);
    const receipt = await tx.wait();
    console.log(`tx:${tx.hash} status=${receipt?.status}`);
  });

task("task:finalize-withdraw", "Finalize withdrawal using a relayer decryption proof")
  .addOptionalParam("address", "Optionally specify the EncryptedStaking contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const stakingDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("EncryptedStaking");
    const stakingContract = await ethers.getContractAt("EncryptedStaking", stakingDeployment.address);

    const [signer] = await ethers.getSigners();
    const stakeInfo = await stakingContract.getStake(signer.address);
    if (!stakeInfo[3] || !stakeInfo[4]) {
      console.log("No pending withdrawal for signer");
      return;
    }

    const handle =
      typeof stakeInfo[0] === "string" ? stakeInfo[0] : ethers.hexlify(stakeInfo[0] as string | Uint8Array);

    const publicDecryptResult = await fhevm.publicDecrypt([handle]);
    const decryptedAmount = publicDecryptResult.clearValues[handle] as bigint;
    const proof = publicDecryptResult.decryptionProof;

    const tx = await stakingContract.connect(signer).finalizeWithdrawal(decryptedAmount, proof);
    console.log(`Wait for tx:${tx.hash}...`);
    const receipt = await tx.wait();
    console.log(`tx:${tx.hash} status=${receipt?.status}`);
  });

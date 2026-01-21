const hre = require("hardhat");
const { ethers, upgrades } = require("hardhat");

async function main() {
  console.log("Upgrading TokenVaultV2 to TokenVaultV3...");

  // Get deployer
  const [deployer] = await ethers.getSigners();
  console.log("Upgrading with account:", deployer.address);

  // Get proxy address from command line or use default
  let proxyAddress = process.argv[2];

  if (!proxyAddress) {
    // Try to get from deployment
    console.log("No proxy address provided. Please provide proxy address as argument:");
    console.log("npx hardhat run scripts/upgrade-to-v3.js <PROXY_ADDRESS>");
    process.exit(1);
  }

  console.log("Upgrading proxy at:", proxyAddress);

  // Get current vault
  const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
  const vaultV2 = TokenVaultV2.attach(proxyAddress);

  console.log("\nCurrent V2 State:");
  const depositFee = await vaultV2.getDepositFee();
  const totalDeposits = await vaultV2.totalDeposits();
  const version = await vaultV2.getImplementationVersion();
  const yieldRate = await vaultV2.getYieldRate();
  const isPaused = await vaultV2.isDepositsPaused();

  console.log("- Deposit Fee:", depositFee.toString());
  console.log("- Total Deposits:", ethers.formatEther(totalDeposits));
  console.log("- Version:", version);
  console.log("- Yield Rate:", yieldRate.toString());
  console.log("- Deposits Paused:", isPaused);

  // Perform upgrade
  console.log("\nPerforming upgrade to V3...");
  const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");

  const vaultV3 = await upgrades.upgradeProxy(proxyAddress, TokenVaultV3, {
    kind: "uups",
  });
  await vaultV3.waitForDeployment();

  console.log("Upgrade complete! Proxy still at:", vaultV3.target);

  // Initialize V3 features
  console.log("\nInitializing V3 features...");
  await vaultV3.initializeV3();
  console.log("V3 features initialized");

  // Verify new V3 state
  console.log("\nNew V3 State:");
  const depositFeeV3 = await vaultV3.getDepositFee();
  const totalDepositsV3 = await vaultV3.totalDeposits();
  const versionV3 = await vaultV3.getImplementationVersion();
  const yieldRateV3 = await vaultV3.getYieldRate();
  const isPausedV3 = await vaultV3.isDepositsPaused();
  const withdrawalDelay = await vaultV3.getWithdrawalDelay();

  console.log("- Deposit Fee:", depositFeeV3.toString());
  console.log("- Total Deposits:", ethers.formatEther(totalDepositsV3));
  console.log("- Version:", versionV3);
  console.log("- Yield Rate:", yieldRateV3.toString());
  console.log("- Deposits Paused:", isPausedV3);
  console.log("- Withdrawal Delay:", withdrawalDelay.toString(), "seconds");

  console.log("\nUpgrade to V3 complete!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

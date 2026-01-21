const hre = require("hardhat");
const { ethers, upgrades } = require("hardhat");

async function main() {
  console.log("Upgrading TokenVaultV1 to TokenVaultV2...");

  // Get deployer
  const [deployer] = await ethers.getSigners();
  console.log("Upgrading with account:", deployer.address);

  // Get proxy address from command line or use default
  let proxyAddress = process.argv[2];

  if (!proxyAddress) {
    // Try to get from deployment
    console.log("No proxy address provided. Please provide proxy address as argument:");
    console.log("npx hardhat run scripts/upgrade-to-v2.js <PROXY_ADDRESS>");
    process.exit(1);
  }

  console.log("Upgrading proxy at:", proxyAddress);

  // Get current vault
  const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
  const vaultV1 = TokenVaultV1.attach(proxyAddress);

  console.log("\nCurrent V1 State:");
  const depositFee = await vaultV1.getDepositFee();
  const totalDeposits = await vaultV1.totalDeposits();
  const version = await vaultV1.getImplementationVersion();

  console.log("- Deposit Fee:", depositFee.toString());
  console.log("- Total Deposits:", ethers.formatEther(totalDeposits));
  console.log("- Version:", version);

  // Perform upgrade
  console.log("\nPerforming upgrade to V2...");
  const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");

  const vaultV2 = await upgrades.upgradeProxy(proxyAddress, TokenVaultV2, {
    kind: "uups",
  });
  await vaultV2.waitForDeployment();

  console.log("Upgrade complete! Proxy still at:", vaultV2.target);

  // Initialize V2 features
  console.log("\nInitializing V2 features...");
  await vaultV2.initializeV2();
  console.log("V2 features initialized");

  // Verify new V2 state
  console.log("\nNew V2 State:");
  const depositFeeV2 = await vaultV2.getDepositFee();
  const totalDepositsV2 = await vaultV2.totalDeposits();
  const versionV2 = await vaultV2.getImplementationVersion();
  const yieldRate = await vaultV2.getYieldRate();
  const isPaused = await vaultV2.isDepositsPaused();

  console.log("- Deposit Fee:", depositFeeV2.toString());
  console.log("- Total Deposits:", ethers.formatEther(totalDepositsV2));
  console.log("- Version:", versionV2);
  console.log("- Yield Rate:", yieldRate.toString());
  console.log("- Deposits Paused:", isPaused);

  console.log("\nUpgrade to V2 complete!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

const hre = require("hardhat");
const { ethers, upgrades } = require("hardhat");

async function main() {
  console.log("Deploying TokenVaultV1...");

  // Get deployer
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with account:", deployer.address);

  // Deploy mock token first
  console.log("\nDeploying MockERC20...");
  const MockERC20 = await ethers.getContractFactory("MockERC20");
  const token = await MockERC20.deploy(ethers.parseEther("1000000"));
  await token.waitForDeployment();
  console.log("MockERC20 deployed at:", token.target);

  // Deploy TokenVaultV1
  console.log("\nDeploying TokenVaultV1...");
  const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");

  const depositFee = 500; // 5%
  const vault = await upgrades.deployProxy(
    TokenVaultV1,
    [token.target, deployer.address, depositFee],
    {
      kind: "uups",
      initializer: "initialize",
    }
  );
  await vault.waitForDeployment();

  console.log("TokenVaultV1 proxy deployed at:", vault.target);
  console.log("TokenVaultV1 implementation deployed at:", await ethers.provider.getStorage(vault.target, 0));

  // Verify configuration
  const fee = await vault.getDepositFee();
  const version = await vault.getImplementationVersion();

  console.log("\nDeployment Configuration:");
  console.log("- Token:", token.target);
  console.log("- Admin:", deployer.address);
  console.log("- Deposit Fee:", fee.toString());
  console.log("- Version:", version);

  console.log("\nTokenVaultV1 deployment complete!");
  console.log("Proxy address:", vault.target);
  console.log("Token address:", token.target);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

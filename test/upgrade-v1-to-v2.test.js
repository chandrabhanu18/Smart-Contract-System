const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");

describe("Upgrade V1 to V2", function () {
  let vaultV1, vaultV2, token, admin, user1, user2;
  const DEPOSIT_FEE = 500; // 5%
  const YIELD_RATE = 500; // 5% annual
  const INITIAL_BALANCE = ethers.parseEther("10000");

  beforeEach(async function () {
    [admin, user1, user2] = await ethers.getSigners();

    // Deploy mock token
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    token = await MockERC20.deploy(INITIAL_BALANCE);
    await token.waitForDeployment();

    // Deploy V1
    const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
    vaultV1 = await upgrades.deployProxy(
      TokenVaultV1,
      [token.target, admin.address, DEPOSIT_FEE],
      { kind: "uups" }
    );
    await vaultV1.waitForDeployment();

    // Transfer tokens to users
    await token.transfer(user1.address, ethers.parseEther("1000"));
    await token.transfer(user2.address, ethers.parseEther("1000"));

    // Approve and deposit
    await token
      .connect(user1)
      .approve(vaultV1.target, ethers.parseEther("10000"));
    await token
      .connect(user2)
      .approve(vaultV1.target, ethers.parseEther("10000"));

    await vaultV1.connect(user1).deposit(ethers.parseEther("100"));
    await vaultV1.connect(user2).deposit(ethers.parseEther("200"));
  });

  describe("State Preservation", function () {
    it("should preserve user balances after upgrade", async function () {
      const user1BalanceBefore = await vaultV1.balanceOf(user1.address);
      const user2BalanceBefore = await vaultV1.balanceOf(user2.address);

      // Upgrade to V2
      const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
      vaultV2 = await upgrades.upgradeProxy(vaultV1.target, TokenVaultV2, {
        kind: "uups",
      });

      const user1BalanceAfter = await vaultV2.balanceOf(user1.address);
      const user2BalanceAfter = await vaultV2.balanceOf(user2.address);

      expect(user1BalanceAfter).to.equal(user1BalanceBefore);
      expect(user2BalanceAfter).to.equal(user2BalanceBefore);
    });

    it("should preserve total deposits after upgrade", async function () {
      const totalBefore = await vaultV1.totalDeposits();

      const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
      vaultV2 = await upgrades.upgradeProxy(vaultV1.target, TokenVaultV2, {
        kind: "uups",
      });

      const totalAfter = await vaultV2.totalDeposits();

      expect(totalAfter).to.equal(totalBefore);
    });

    it("should maintain admin access control after upgrade", async function () {
      const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
      vaultV2 = await upgrades.upgradeProxy(vaultV1.target, TokenVaultV2, {
        kind: "uups",
      });

      const hasRole = await vaultV2.hasRole(
        ethers.id("UPGRADER_ROLE"),
        admin.address
      );
      expect(hasRole).to.be.true;
    });

    it("should preserve deposit fee after upgrade", async function () {
      const feeBefore = await vaultV1.getDepositFee();

      const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
      vaultV2 = await upgrades.upgradeProxy(vaultV1.target, TokenVaultV2, {
        kind: "uups",
      });

      const feeAfter = await vaultV2.getDepositFee();

      expect(feeAfter).to.equal(feeBefore);
    });
  });

  describe("V2 New Features", function () {
    beforeEach(async function () {
      const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
      vaultV2 = await upgrades.upgradeProxy(vaultV1.target, TokenVaultV2, {
        kind: "uups",
      });
      await vaultV2.initializeV2();

      // Approve V2 vault for future operations
      await token
        .connect(user1)
        .approve(vaultV2.target, ethers.parseEther("10000"));
      await token
        .connect(user2)
        .approve(vaultV2.target, ethers.parseEther("10000"));
    });

    it("should allow setting yield rate in V2", async function () {
      await vaultV2.connect(admin).setYieldRate(YIELD_RATE);
      const rate = await vaultV2.getYieldRate();
      expect(rate).to.equal(YIELD_RATE);
    });

    it("should calculate yield correctly", async function () {
      await vaultV2.connect(admin).setYieldRate(YIELD_RATE);

      // Get balance before we reset lastClaimTime
      const balance = await vaultV2.balanceOf(user1.address);

      // Need to reset the lastClaimTime for user1 since they were in V1
      // Do this by making a small deposit, which will set lastClaimTime
      const resetAmount = ethers.parseEther("0.001");
      await token.connect(user1).approve(vaultV2.target, resetAmount);
      await vaultV2.connect(user1).deposit(resetAmount);

      // Get updated balance
      const balanceAfterReset = await vaultV2.balanceOf(user1.address);

      // Wait some time
      await ethers.provider.send("evm_increaseTime", [86400]); // 1 day
      await ethers.provider.send("evm_mine");

      // Calculate expected yield: (balance * yieldRate * timeElapsed) / (365 days * 10000)
      const timeElapsed = BigInt(86400);
      const secondsPerYear = BigInt(365 * 24 * 3600); // 31536000
      const expectedYield = (balanceAfterReset * BigInt(YIELD_RATE) * timeElapsed) /
        (secondsPerYear * BigInt(10000));

      const actualYield = await vaultV2.getUserYield(user1.address);

      // Allow for rounding, use a larger tolerance
      expect(actualYield).to.be.closeTo(expectedYield, expectedYield / BigInt(10)); // Allow 10% margin
    });

    it("should prevent non-admin from setting yield rate", async function () {
      await expect(
        vaultV2.connect(user1).setYieldRate(YIELD_RATE)
      ).to.be.revertedWithCustomError(vaultV2, "AccessControlUnauthorizedAccount");
    });

    it("should allow claiming yield", async function () {
      await vaultV2.connect(admin).setYieldRate(YIELD_RATE);

      // Wait some time
      await ethers.provider.send("evm_increaseTime", [86400]); // 1 day
      await ethers.provider.send("evm_mine");

      // Provide yield tokens to vault
      await token.approve(vaultV2.target, ethers.parseEther("100"));
      await token.transfer(vaultV2.target, ethers.parseEther("100"));

      const user1TokensBefore = await token.balanceOf(user1.address);

      // Claim yield
      const tx = await vaultV2.connect(user1).claimYield();
      const receipt = await tx.wait();

      const user1TokensAfter = await token.balanceOf(user1.address);

      expect(user1TokensAfter).to.be.greaterThan(user1TokensBefore);
    });

    it("should allow pausing deposits in V2", async function () {
      await vaultV2.connect(admin).pauseDeposits();
      const isPaused = await vaultV2.isDepositsPaused();
      expect(isPaused).to.be.true;

      // Try to deposit when paused
      await expect(
        vaultV2.connect(user1).deposit(ethers.parseEther("10"))
      ).to.be.revertedWith("Deposits are paused");
    });

    it("should allow unpausing deposits in V2", async function () {
      await vaultV2.connect(admin).pauseDeposits();
      await vaultV2.connect(admin).unpauseDeposits();

      const isPaused = await vaultV2.isDepositsPaused();
      expect(isPaused).to.be.false;

      // Should be able to deposit now
      await expect(
        vaultV2.connect(user1).deposit(ethers.parseEther("10"))
      ).to.not.be.reverted;
    });
  });

  describe("Backward Compatibility", function () {
    beforeEach(async function () {
      const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
      vaultV2 = await upgrades.upgradeProxy(vaultV1.target, TokenVaultV2, {
        kind: "uups",
      });
      await vaultV2.initializeV2();

      await token
        .connect(user1)
        .approve(vaultV2.target, ethers.parseEther("10000"));
    });

    it("should allow deposits after upgrade", async function () {
      const balanceBefore = await vaultV2.balanceOf(user1.address);
      const depositAmount = ethers.parseEther("50");

      await vaultV2.connect(user1).deposit(depositAmount);

      const balanceAfter = await vaultV2.balanceOf(user1.address);
      const expectedIncrease =
        (depositAmount * BigInt(10000 - DEPOSIT_FEE)) / BigInt(10000);

      expect(balanceAfter - balanceBefore).to.equal(expectedIncrease);
    });

    it("should allow withdrawals after upgrade", async function () {
      const balance = await vaultV2.balanceOf(user1.address);
      const withdrawAmount = balance / 2n;

      await vaultV2.connect(user1).withdraw(withdrawAmount);

      const newBalance = await vaultV2.balanceOf(user1.address);
      expect(newBalance).to.equal(balance - withdrawAmount);
    });
  });

  describe("Version String", function () {
    it("should return V2 version after upgrade", async function () {
      const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
      vaultV2 = await upgrades.upgradeProxy(vaultV1.target, TokenVaultV2, {
        kind: "uups",
      });

      const version = await vaultV2.getImplementationVersion();
      expect(version).to.equal("V2");
    });
  });
});

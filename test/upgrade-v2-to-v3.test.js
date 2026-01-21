const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");

describe("Upgrade V2 to V3", function () {
  let vaultV2, vaultV3, token, admin, user1, user2;
  const DEPOSIT_FEE = 500; // 5%
  const YIELD_RATE = 500; // 5% annual
  const WITHDRAWAL_DELAY = 86400; // 1 day
  const INITIAL_BALANCE = ethers.parseEther("10000");

  beforeEach(async function () {
    [admin, user1, user2] = await ethers.getSigners();

    // Deploy mock token
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    token = await MockERC20.deploy(INITIAL_BALANCE);
    await token.waitForDeployment();

    // Deploy V1 and upgrade to V2
    const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
    vaultV2 = await upgrades.deployProxy(
      TokenVaultV1,
      [token.target, admin.address, DEPOSIT_FEE],
      { kind: "uups" }
    );
    await vaultV2.waitForDeployment();

    const TokenVaultV2 = await ethers.getContractFactory("TokenVaultV2");
    vaultV2 = await upgrades.upgradeProxy(vaultV2.target, TokenVaultV2, {
      kind: "uups",
    });
    await vaultV2.initializeV2();

    // Transfer tokens to users
    await token.transfer(user1.address, ethers.parseEther("1000"));
    await token.transfer(user2.address, ethers.parseEther("1000"));

    // Approve and deposit
    await token
      .connect(user1)
      .approve(vaultV2.target, ethers.parseEther("10000"));
    await token
      .connect(user2)
      .approve(vaultV2.target, ethers.parseEther("10000"));

    await vaultV2.connect(user1).deposit(ethers.parseEther("100"));
    await vaultV2.connect(user2).deposit(ethers.parseEther("200"));

    // Set yield rate in V2
    await vaultV2.connect(admin).setYieldRate(YIELD_RATE);
  });

  describe("State Preservation", function () {
    it("should preserve all V2 state after upgrade", async function () {
      const user1BalanceBefore = await vaultV2.balanceOf(user1.address);
      const totalDepositsBefore = await vaultV2.totalDeposits();
      const yieldRateBefore = await vaultV2.getYieldRate();
      const depositFeeBefore = await vaultV2.getDepositFee();

      // Upgrade to V3
      const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
      vaultV3 = await upgrades.upgradeProxy(vaultV2.target, TokenVaultV3, {
        kind: "uups",
      });
      await vaultV3.initializeV3();

      const user1BalanceAfter = await vaultV3.balanceOf(user1.address);
      const totalDepositsAfter = await vaultV3.totalDeposits();
      const yieldRateAfter = await vaultV3.getYieldRate();
      const depositFeeAfter = await vaultV3.getDepositFee();

      expect(user1BalanceAfter).to.equal(user1BalanceBefore);
      expect(totalDepositsAfter).to.equal(totalDepositsBefore);
      expect(yieldRateAfter).to.equal(yieldRateBefore);
      expect(depositFeeAfter).to.equal(depositFeeBefore);
    });

    it("should maintain admin and pauser roles after upgrade", async function () {
      const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
      vaultV3 = await upgrades.upgradeProxy(vaultV2.target, TokenVaultV3, {
        kind: "uups",
      });
      await vaultV3.initializeV3();

      const DEFAULT_ADMIN_ROLE = "0x0000000000000000000000000000000000000000000000000000000000000000";
      const PAUSER_ROLE = ethers.id("PAUSER_ROLE");
      const UPGRADER_ROLE = ethers.id("UPGRADER_ROLE");

      const hasAdminRole = await vaultV3.hasRole(
        DEFAULT_ADMIN_ROLE,
        admin.address
      );
      const hasPauserRole = await vaultV3.hasRole(
        PAUSER_ROLE,
        admin.address
      );
      const hasUpgraderRole = await vaultV3.hasRole(
        UPGRADER_ROLE,
        admin.address
      );

      expect(hasAdminRole).to.be.true;
      expect(hasPauserRole).to.be.true;
      expect(hasUpgraderRole).to.be.true;
    });
  });

  describe("V3 Withdrawal Delay Feature", function () {
    beforeEach(async function () {
      const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
      vaultV3 = await upgrades.upgradeProxy(vaultV2.target, TokenVaultV3, {
        kind: "uups",
      });
      await vaultV3.initializeV3();

      await token
        .connect(user1)
        .approve(vaultV3.target, ethers.parseEther("10000"));

      await vaultV3.connect(admin).setWithdrawalDelay(WITHDRAWAL_DELAY);
    });

    it("should allow setting withdrawal delay", async function () {
      const delay = await vaultV3.getWithdrawalDelay();
      expect(delay).to.equal(WITHDRAWAL_DELAY);
    });

    it("should handle withdrawal requests correctly", async function () {
      const balance = await vaultV3.balanceOf(user1.address);
      const withdrawAmount = balance / 2n;

      await vaultV3.connect(user1).requestWithdrawal(withdrawAmount);

      const request = await vaultV3.getWithdrawalRequest(user1.address);
      expect(request.amount).to.equal(withdrawAmount);
      expect(request.requestTime).to.be.greaterThan(0);
    });

    it("should enforce withdrawal delay", async function () {
      const balance = await vaultV3.balanceOf(user1.address);
      const withdrawAmount = balance / 2n;

      await vaultV3.connect(user1).requestWithdrawal(withdrawAmount);

      // Try to execute immediately
      await expect(
        vaultV3.connect(user1).executeWithdrawal()
      ).to.be.revertedWith("Withdrawal delay not met");
    });

    it("should allow withdrawal after delay", async function () {
      const balance = await vaultV3.balanceOf(user1.address);
      const withdrawAmount = balance / 2n;

      await vaultV3.connect(user1).requestWithdrawal(withdrawAmount);

      // Increase time
      await ethers.provider.send("evm_increaseTime", [WITHDRAWAL_DELAY + 1]);
      await ethers.provider.send("evm_mine");

      const user1TokensBefore = await token.balanceOf(user1.address);

      // Execute withdrawal
      await vaultV3.connect(user1).executeWithdrawal();

      const user1TokensAfter = await token.balanceOf(user1.address);
      expect(user1TokensAfter - user1TokensBefore).to.equal(withdrawAmount);
    });

    it("should prevent premature withdrawal execution", async function () {
      const balance = await vaultV3.balanceOf(user1.address);
      const withdrawAmount = balance / 2n;

      await vaultV3.connect(user1).requestWithdrawal(withdrawAmount);

      // Increase time but not enough
      await ethers.provider.send("evm_increaseTime", [Math.floor(WITHDRAWAL_DELAY / 2)]);
      await ethers.provider.send("evm_mine");

      await expect(
        vaultV3.connect(user1).executeWithdrawal()
      ).to.be.revertedWith("Withdrawal delay not met");
    });

    it("should cancel previous withdrawal request with new request", async function () {
      const balance = await vaultV3.balanceOf(user1.address);
      const amount1 = balance / 3n;
      const amount2 = balance / 2n;

      // First request
      await vaultV3.connect(user1).requestWithdrawal(amount1);
      const request1 = await vaultV3.getWithdrawalRequest(user1.address);
      expect(request1.amount).to.equal(amount1);

      // New request should overwrite
      await vaultV3.connect(user1).requestWithdrawal(amount2);
      const request2 = await vaultV3.getWithdrawalRequest(user1.address);
      expect(request2.amount).to.equal(amount2);

      // Wait for delay
      await ethers.provider.send("evm_increaseTime", [WITHDRAWAL_DELAY + 1]);
      await ethers.provider.send("evm_mine");

      // Execute should use new amount
      const user1TokensBefore = await token.balanceOf(user1.address);
      await vaultV3.connect(user1).executeWithdrawal();
      const user1TokensAfter = await token.balanceOf(user1.address);

      expect(user1TokensAfter - user1TokensBefore).to.equal(amount2);
    });
  });

  describe("V3 Emergency Withdraw", function () {
    beforeEach(async function () {
      const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
      vaultV3 = await upgrades.upgradeProxy(vaultV2.target, TokenVaultV3, {
        kind: "uups",
      });
      await vaultV3.initializeV3();

      await vaultV3.connect(admin).setWithdrawalDelay(WITHDRAWAL_DELAY);
    });

    it("should allow emergency withdrawals", async function () {
      const balance = await vaultV3.balanceOf(user1.address);

      const user1TokensBefore = await token.balanceOf(user1.address);

      // Emergency withdraw
      await vaultV3.connect(user1).emergencyWithdraw();

      const user1TokensAfter = await token.balanceOf(user1.address);
      expect(user1TokensAfter - user1TokensBefore).to.equal(balance);

      // Balance should be zero
      const newBalance = await vaultV3.balanceOf(user1.address);
      expect(newBalance).to.equal(0);
    });

    it("should bypass delay for emergency withdrawals", async function () {
      const balance = await vaultV3.balanceOf(user1.address);

      // Request withdrawal
      await vaultV3.connect(user1).requestWithdrawal(balance);

      // Immediately emergency withdraw without waiting
      const user1TokensBefore = await token.balanceOf(user1.address);
      await vaultV3.connect(user1).emergencyWithdraw();
      const user1TokensAfter = await token.balanceOf(user1.address);

      expect(user1TokensAfter - user1TokensBefore).to.equal(balance);
    });

    it("should clear pending withdrawal on emergency withdraw", async function () {
      const balance = await vaultV3.balanceOf(user1.address);

      // Request withdrawal
      await vaultV3.connect(user1).requestWithdrawal(balance);

      // Emergency withdraw
      await vaultV3.connect(user1).emergencyWithdraw();

      // Check pending withdrawal is cleared
      const request = await vaultV3.getWithdrawalRequest(user1.address);
      expect(request.amount).to.equal(0);
    });

    it("should prevent emergency withdrawal with no balance", async function () {
      // Get a new signer that has never deposited
      const signers = await ethers.getSigners();
      const newUser = signers[3]; // Use 4th signer
      
      await expect(
        vaultV3.connect(newUser).emergencyWithdraw()
      ).to.be.revertedWith("No balance to withdraw");
    });
  });

  describe("Backward Compatibility", function () {
    beforeEach(async function () {
      const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
      vaultV3 = await upgrades.upgradeProxy(vaultV2.target, TokenVaultV3, {
        kind: "uups",
      });
      await vaultV3.initializeV3();

      await token
        .connect(user1)
        .approve(vaultV3.target, ethers.parseEther("10000"));
    });

    it("should allow deposits after upgrade", async function () {
      const balanceBefore = await vaultV3.balanceOf(user1.address);
      const depositAmount = ethers.parseEther("50");

      await vaultV3.connect(user1).deposit(depositAmount);

      const balanceAfter = await vaultV3.balanceOf(user1.address);
      const expectedIncrease =
        (depositAmount * BigInt(10000 - DEPOSIT_FEE)) / BigInt(10000);

      expect(balanceAfter - balanceBefore).to.equal(expectedIncrease);
    });

    it("should allow yield claiming after upgrade", async function () {
      // Wait for yield to accrue
      await ethers.provider.send("evm_increaseTime", [86400]);
      await ethers.provider.send("evm_mine");

      // Provide yield tokens
      await token.approve(vaultV3.target, ethers.parseEther("100"));
      await token.transfer(vaultV3.target, ethers.parseEther("100"));

      const user1TokensBefore = await token.balanceOf(user1.address);

      // Claim yield
      await vaultV3.connect(user1).claimYield();

      const user1TokensAfter = await token.balanceOf(user1.address);
      expect(user1TokensAfter).to.be.greaterThan(user1TokensBefore);
    });

    it("should allow pause/unpause after upgrade", async function () {
      await vaultV3.connect(admin).pauseDeposits();
      let isPaused = await vaultV3.isDepositsPaused();
      expect(isPaused).to.be.true;

      await vaultV3.connect(admin).unpauseDeposits();
      isPaused = await vaultV3.isDepositsPaused();
      expect(isPaused).to.be.false;
    });
  });

  describe("Version String", function () {
    it("should return V3 version after upgrade", async function () {
      const TokenVaultV3 = await ethers.getContractFactory("TokenVaultV3");
      vaultV3 = await upgrades.upgradeProxy(vaultV2.target, TokenVaultV3, {
        kind: "uups",
      });

      const version = await vaultV3.getImplementationVersion();
      expect(version).to.equal("V3");
    });
  });
});

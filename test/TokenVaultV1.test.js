const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");

describe("TokenVaultV1", function () {
  let vault, token, admin, user1, user2;
  const DEPOSIT_FEE = 500; // 5%
  const INITIAL_BALANCE = ethers.parseEther("10000");

  beforeEach(async function () {
    [admin, user1, user2] = await ethers.getSigners();

    // Deploy mock token
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    token = await MockERC20.deploy(INITIAL_BALANCE);
    await token.waitForDeployment();

    // Deploy vault as UUPS proxy
    const TokenVaultV1 = await ethers.getContractFactory("TokenVaultV1");
    vault = await upgrades.deployProxy(
      TokenVaultV1,
      [token.target, admin.address, DEPOSIT_FEE],
      { kind: "uups", initializer: "initialize" }
    );
    await vault.waitForDeployment();

    // Transfer tokens to users
    await token.transfer(user1.address, ethers.parseEther("1000"));
    await token.transfer(user2.address, ethers.parseEther("1000"));

    // Approve vault to spend tokens
    await token
      .connect(user1)
      .approve(vault.target, ethers.parseEther("10000"));
    await token
      .connect(user2)
      .approve(vault.target, ethers.parseEther("10000"));
  });

  describe("Initialization", function () {
    it("should initialize with correct parameters", async function () {
      const fee = await vault.getDepositFee();
      const version = await vault.getImplementationVersion();

      expect(fee).to.equal(DEPOSIT_FEE);
      expect(version).to.equal("V1");
    });

    it("should prevent reinitialization", async function () {
      await expect(
        vault.initialize(token.target, admin.address, DEPOSIT_FEE)
      ).to.be.revertedWithCustomError(
        vault,
        "InvalidInitialization"
      );
    });
  });

  describe("Deposits", function () {
    it("should allow deposits and update balances", async function () {
      const depositAmount = ethers.parseEther("100");
      const expectedAfterFee =
        (depositAmount * BigInt(10000 - DEPOSIT_FEE)) / BigInt(10000);

      await vault.connect(user1).deposit(depositAmount);

      const balance = await vault.balanceOf(user1.address);
      expect(balance).to.equal(expectedAfterFee);

      const totalDeposits = await vault.totalDeposits();
      expect(totalDeposits).to.equal(expectedAfterFee);
    });

    it("should deduct deposit fee correctly", async function () {
      const depositAmount = ethers.parseEther("1000");
      const expectedFee = (depositAmount * BigInt(DEPOSIT_FEE)) / BigInt(10000);
      const expectedCredit =
        (depositAmount * BigInt(10000 - DEPOSIT_FEE)) / BigInt(10000);

      const user1BalanceBefore = await token.balanceOf(user1.address);

      await vault.connect(user1).deposit(depositAmount);

      const user1BalanceAfter = await token.balanceOf(user1.address);
      const vaultBalance = await token.balanceOf(vault.target);
      const userCredit = await vault.balanceOf(user1.address);

      expect(user1BalanceBefore - user1BalanceAfter).to.equal(depositAmount);
      expect(userCredit).to.equal(expectedCredit);
      expect(vaultBalance).to.equal(depositAmount);
    });

    it("should handle multiple deposits correctly", async function () {
      const amount1 = ethers.parseEther("100");
      const amount2 = ethers.parseEther("200");

      await vault.connect(user1).deposit(amount1);
      await vault.connect(user1).deposit(amount2);

      const expectedBalance =
        ((amount1 + amount2) * BigInt(10000 - DEPOSIT_FEE)) / BigInt(10000);
      const balance = await vault.balanceOf(user1.address);

      expect(balance).to.equal(expectedBalance);
    });
  });

  describe("Withdrawals", function () {
    beforeEach(async function () {
      const depositAmount = ethers.parseEther("100");
      await vault.connect(user1).deposit(depositAmount);
    });

    it("should allow withdrawals and update balances", async function () {
      const balance = await vault.balanceOf(user1.address);
      const withdrawAmount = balance / 2n;

      const user1TokensBefore = await token.balanceOf(user1.address);

      await vault.connect(user1).withdraw(withdrawAmount);

      const user1TokensAfter = await token.balanceOf(user1.address);
      const newBalance = await vault.balanceOf(user1.address);

      expect(user1TokensAfter - user1TokensBefore).to.equal(withdrawAmount);
      expect(newBalance).to.equal(balance - withdrawAmount);
    });

    it("should prevent withdrawal of more than balance", async function () {
      const balance = await vault.balanceOf(user1.address);
      const tooMuch = balance + ethers.parseEther("1");

      await expect(
        vault.connect(user1).withdraw(tooMuch)
      ).to.be.revertedWith("Insufficient balance");
    });

    it("should update total deposits on withdrawal", async function () {
      const totalBefore = await vault.totalDeposits();
      const balance = await vault.balanceOf(user1.address);
      const withdrawAmount = balance / 2n;

      await vault.connect(user1).withdraw(withdrawAmount);

      const totalAfter = await vault.totalDeposits();
      expect(totalBefore - totalAfter).to.equal(withdrawAmount);
    });

    it("should prevent zero amount withdrawals", async function () {
      await expect(vault.connect(user1).withdraw(0)).to.be.revertedWith(
        "Withdraw amount must be greater than 0"
      );
    });
  });

  describe("View Functions", function () {
    beforeEach(async function () {
      const depositAmount = ethers.parseEther("100");
      await vault.connect(user1).deposit(depositAmount);
      await vault.connect(user2).deposit(depositAmount);
    });

    it("should return correct balanceOf", async function () {
      const expectedBalance =
        (ethers.parseEther("100") * BigInt(10000 - DEPOSIT_FEE)) / BigInt(10000);

      const balance1 = await vault.balanceOf(user1.address);
      const balance2 = await vault.balanceOf(user2.address);

      expect(balance1).to.equal(expectedBalance);
      expect(balance2).to.equal(expectedBalance);
    });

    it("should return correct totalDeposits", async function () {
      const expectedTotal =
        (ethers.parseEther("200") * BigInt(10000 - DEPOSIT_FEE)) / BigInt(10000);
      const total = await vault.totalDeposits();

      expect(total).to.equal(expectedTotal);
    });

    it("should return correct deposit fee", async function () {
      const fee = await vault.getDepositFee();
      expect(fee).to.equal(DEPOSIT_FEE);
    });

    it("should return version string", async function () {
      const version = await vault.getImplementationVersion();
      expect(version).to.equal("V1");
    });
  });

  describe("Edge Cases", function () {
    it("should handle zero balance queries", async function () {
      const balance = await vault.balanceOf(user1.address);
      expect(balance).to.equal(0);
    });

    it("should prevent deposits with zero amount", async function () {
      await expect(vault.connect(user1).deposit(0)).to.be.revertedWith(
        "Deposit amount must be greater than 0"
      );
    });
  });
});

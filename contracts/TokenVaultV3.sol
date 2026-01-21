// SPDX-License-Identifier: MIT
pragma solidity 0.8.22;

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @title TokenVaultV3
 * @dev Version 3 of upgradeable TokenVault adding withdrawal delays and emergency mechanisms
 * Maintains backward compatibility with V1 and V2
 */
contract TokenVaultV3 is
    Initializable,
    UUPSUpgradeable,
    AccessControlUpgradeable
{
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    /// @custom:storage-location erc7201:TokenVault.main
    struct MainStorage {
        IERC20 token;
        address admin;
        uint256 depositFee; // In basis points (e.g., 500 = 5%)
        mapping(address user => uint256 amount) userBalances;
        uint256 totalDeposits;
    }

    /// @custom:storage-location erc7201:TokenVault.yield
    struct YieldStorage {
        uint256 yieldRate; // In basis points annually (e.g., 500 = 5%)
        mapping(address user => uint256 amount) accumulatedYield;
        mapping(address user => uint256 lastClaimTime) lastClaimTime;
        bool depositsPaused;
        uint256 __gap1;
        uint256 __gap2;
    }

    /// @custom:storage-location erc7201:TokenVault.withdrawal
    struct WithdrawalStorage {
        uint256 withdrawalDelay; // In seconds
        mapping(address user => WithdrawalRequest) withdrawalRequests;
        uint256 __gap1;
    }

    struct WithdrawalRequest {
        uint256 amount;
        uint256 requestTime;
    }

    // keccak256(abi.encode(uint256(keccak256("TokenVault.main")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant MAIN_STORAGE_LOCATION =
        0x3b1ff73c4fe8c25f9d16fa8df9fef6aa5c2825c2f0e63ee08b8ee1c0c6c0ca00;

    // keccak256(abi.encode(uint256(keccak256("TokenVault.yield")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant YIELD_STORAGE_LOCATION =
        0x2b1ff73c4fe8c25f9d16fa8df9fef6aa5c2825c2f0e63ee08b8ee1c0c6c0ca01;

    // keccak256(abi.encode(uint256(keccak256("TokenVault.withdrawal")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant WITHDRAWAL_STORAGE_LOCATION =
        0x1b1ff73c4fe8c25f9d16fa8df9fef6aa5c2825c2f0e63ee08b8ee1c0c6c0ca02;

    /**
     * @dev Get main storage reference
     */
    function _getMainStorage() internal pure returns (MainStorage storage $) {
        assembly {
            $.slot := MAIN_STORAGE_LOCATION
        }
    }

    /**
     * @dev Get yield storage reference
     */
    function _getYieldStorage() internal pure returns (YieldStorage storage $) {
        assembly {
            $.slot := YIELD_STORAGE_LOCATION
        }
    }

    /**
     * @dev Get withdrawal storage reference
     */
    function _getWithdrawalStorage()
        internal
        pure
        returns (WithdrawalStorage storage $)
    {
        assembly {
            $.slot := WITHDRAWAL_STORAGE_LOCATION
        }
    }

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev Initialize TokenVault with configuration (V1 compatibility)
     * @param _token Address of the ERC20 token
     * @param _admin Address with admin privileges
     * @param _depositFee Deposit fee in basis points (e.g., 500 = 5%)
     */
    function initialize(
        address _token,
        address _admin,
        uint256 _depositFee
    ) external initializer {
        require(_token != address(0), "Invalid token address");
        require(_admin != address(0), "Invalid admin address");
        require(_depositFee < 10000, "Fee too high");

        MainStorage storage $ = _getMainStorage();
        $.token = IERC20(_token);
        $.admin = _admin;
        $.depositFee = _depositFee;
        $.totalDeposits = 0;

        YieldStorage storage $$ = _getYieldStorage();
        $$.yieldRate = 0;
        $$.depositsPaused = false;

        WithdrawalStorage storage $$$ = _getWithdrawalStorage();
        $$$.withdrawalDelay = 0;

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(UPGRADER_ROLE, _admin);
        _grantRole(PAUSER_ROLE, _admin);

        emit Initialized(_token, _admin, _depositFee);
    }

    /**
     * @dev Reinitialize for V2 upgrade
     */
    function initializeV2() external reinitializer(2) {
        YieldStorage storage $$ = _getYieldStorage();
        $$.yieldRate = 0;
        $$.depositsPaused = false;
        emit V2Initialized();
    }

    /**
     * @dev Reinitialize for V3 upgrade
     */
    function initializeV3() external reinitializer(3) {
        WithdrawalStorage storage $$$ = _getWithdrawalStorage();
        $$$.withdrawalDelay = 0;

        // Ensure admin has PAUSER_ROLE
        MainStorage storage $ = _getMainStorage();
        if (!hasRole(PAUSER_ROLE, $.admin)) {
            _grantRole(PAUSER_ROLE, $.admin);
        }

        emit V3Initialized();
    }

    /**
     * @dev Deposit tokens into the vault
     * @param amount Amount of tokens to deposit
     */
    function deposit(uint256 amount) external {
        require(amount > 0, "Deposit amount must be greater than 0");
        require(!_getYieldStorage().depositsPaused, "Deposits are paused");

        MainStorage storage $ = _getMainStorage();

        // Calculate fee
        uint256 fee = (amount * $.depositFee) / 10000;
        uint256 amountAfterFee = amount - fee;

        // Transfer tokens from user to vault
        require(
            $.token.transferFrom(msg.sender, address(this), amount),
            "Transfer failed"
        );

        // Update balances
        $.userBalances[msg.sender] += amountAfterFee;
        $.totalDeposits += amountAfterFee;

        // Reset last claim time for yield
        YieldStorage storage $$ = _getYieldStorage();
        if ($$.lastClaimTime[msg.sender] == 0) {
            $$.lastClaimTime[msg.sender] = block.timestamp;
        }

        emit Deposited(msg.sender, amount, fee, amountAfterFee);
    }

    /**
     * @dev Withdraw tokens from the vault (legacy, without delay)
     * @param amount Amount of tokens to withdraw
     */
    function withdraw(uint256 amount) external {
        require(amount > 0, "Withdraw amount must be greater than 0");

        MainStorage storage $ = _getMainStorage();
        require($.userBalances[msg.sender] >= amount, "Insufficient balance");

        // Update balances
        $.userBalances[msg.sender] -= amount;
        $.totalDeposits -= amount;

        // Transfer tokens to user
        require($.token.transfer(msg.sender, amount), "Transfer failed");

        emit Withdrawn(msg.sender, amount);
    }

    /**
     * @dev Get user balance
     * @param user Address of the user
     * @return User balance in vault
     */
    function balanceOf(address user) external view returns (uint256) {
        return _getMainStorage().userBalances[user];
    }

    /**
     * @dev Get total deposits in vault
     * @return Total deposits (after fees)
     */
    function totalDeposits() external view returns (uint256) {
        return _getMainStorage().totalDeposits;
    }

    /**
     * @dev Get deposit fee
     * @return Deposit fee in basis points
     */
    function getDepositFee() external view returns (uint256) {
        return _getMainStorage().depositFee;
    }

    /**
     * @dev Get implementation version
     * @return Version string
     */
    function getImplementationVersion() external pure returns (string memory) {
        return "V3";
    }

    /**
     * @dev Set yield rate (admin only)
     * @param _yieldRate Yield rate in basis points annually
     */
    function setYieldRate(uint256 _yieldRate)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        require(_yieldRate < 10000, "Yield rate too high");
        _getYieldStorage().yieldRate = _yieldRate;
        emit YieldRateUpdated(_yieldRate);
    }

    /**
     * @dev Get current yield rate
     * @return Yield rate in basis points
     */
    function getYieldRate() external view returns (uint256) {
        return _getYieldStorage().yieldRate;
    }

    /**
     * @dev Calculate pending yield for user
     * @param user Address of the user
     * @return Pending yield amount
     */
    function getUserYield(address user) external view returns (uint256) {
        MainStorage storage $ = _getMainStorage();
        YieldStorage storage $$ = _getYieldStorage();

        uint256 balance = $.userBalances[user];
        if (balance == 0) return 0;

        uint256 lastClaim = $$.lastClaimTime[user];
        // If lastClaimTime is 0 (user existed before V2), don't accrue yield yet
        if (lastClaim == 0) return $$.accumulatedYield[user];

        uint256 timeElapsed = block.timestamp - lastClaim;
        if (timeElapsed == 0) return $$.accumulatedYield[user];

        // Yield = (balance * yieldRate * timeElapsed) / (365 days * 10000)
        uint256 secondsPerYear = 365 days;
        uint256 yieldAmount = (balance * $$.yieldRate * timeElapsed) /
            (secondsPerYear * 10000);

        return $$.accumulatedYield[user] + yieldAmount;
    }

    /**
     * @dev Claim accumulated yield
     * @return Amount of yield claimed
     */
    function claimYield() external returns (uint256) {
        MainStorage storage $ = _getMainStorage();
        YieldStorage storage $$ = _getYieldStorage();

        uint256 balance = $.userBalances[msg.sender];
        require(balance > 0, "No balance to claim yield");

        uint256 timeElapsed = block.timestamp - $$.lastClaimTime[msg.sender];
        require(timeElapsed > 0, "No time passed since last claim");

        // Calculate yield
        uint256 secondsPerYear = 365 days;
        uint256 yieldAmount = (balance * $$.yieldRate * timeElapsed) /
            (secondsPerYear * 10000);

        // Add accumulated yield
        uint256 totalYield = $$.accumulatedYield[msg.sender] + yieldAmount;
        require(totalYield > 0, "No yield to claim");

        // Reset claim time and accumulated yield
        $$.lastClaimTime[msg.sender] = block.timestamp;
        $$.accumulatedYield[msg.sender] = 0;

        // Transfer yield to user (assume vault has sufficient tokens)
        require($.token.transfer(msg.sender, totalYield), "Transfer failed");

        emit YieldClaimed(msg.sender, totalYield);
        return totalYield;
    }

    /**
     * @dev Pause deposits
     */
    function pauseDeposits() external onlyRole(PAUSER_ROLE) {
        _getYieldStorage().depositsPaused = true;
        emit DepositsPaused();
    }

    /**
     * @dev Unpause deposits
     */
    function unpauseDeposits() external onlyRole(PAUSER_ROLE) {
        _getYieldStorage().depositsPaused = false;
        emit DepositsUnpaused();
    }

    /**
     * @dev Check if deposits are paused
     * @return True if deposits are paused
     */
    function isDepositsPaused() external view returns (bool) {
        return _getYieldStorage().depositsPaused;
    }

    /**
     * @dev Set withdrawal delay
     * @param _delaySeconds Delay in seconds
     */
    function setWithdrawalDelay(uint256 _delaySeconds)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        _getWithdrawalStorage().withdrawalDelay = _delaySeconds;
        emit WithdrawalDelayUpdated(_delaySeconds);
    }

    /**
     * @dev Get withdrawal delay
     * @return Delay in seconds
     */
    function getWithdrawalDelay() external view returns (uint256) {
        return _getWithdrawalStorage().withdrawalDelay;
    }

    /**
     * @dev Request a withdrawal with delay
     * @param amount Amount to withdraw
     */
    function requestWithdrawal(uint256 amount) external {
        require(amount > 0, "Withdrawal amount must be greater than 0");

        MainStorage storage $ = _getMainStorage();
        require($.userBalances[msg.sender] >= amount, "Insufficient balance");

        WithdrawalStorage storage $$$ = _getWithdrawalStorage();
        $$$. withdrawalRequests[msg.sender] = WithdrawalRequest(
            amount,
            block.timestamp
        );

        emit WithdrawalRequested(msg.sender, amount, block.timestamp);
    }

    /**
     * @dev Execute a pending withdrawal
     * @return Amount withdrawn
     */
    function executeWithdrawal() external returns (uint256) {
        WithdrawalStorage storage $$$ = _getWithdrawalStorage();
        WithdrawalRequest memory request = $$$.withdrawalRequests[msg.sender];

        require(request.amount > 0, "No pending withdrawal");
        require(
            block.timestamp >=
                request.requestTime + $$$.withdrawalDelay,
            "Withdrawal delay not met"
        );

        MainStorage storage $ = _getMainStorage();
        require(
            $.userBalances[msg.sender] >= request.amount,
            "Insufficient balance"
        );

        // Clear withdrawal request
        delete $$$.withdrawalRequests[msg.sender];

        // Update balances
        $.userBalances[msg.sender] -= request.amount;
        $.totalDeposits -= request.amount;

        // Transfer tokens to user
        require(
            $.token.transfer(msg.sender, request.amount),
            "Transfer failed"
        );

        emit WithdrawalExecuted(msg.sender, request.amount);
        return request.amount;
    }

    /**
     * @dev Get withdrawal request for user
     * @param user Address of user
     * @return amount Amount requested
     * @return requestTime Time of request
     */
    function getWithdrawalRequest(address user)
        external
        view
        returns (uint256 amount, uint256 requestTime)
    {
        WithdrawalRequest memory request = _getWithdrawalStorage()
            .withdrawalRequests[user];
        return (request.amount, request.requestTime);
    }

    /**
     * @dev Emergency withdrawal (bypasses delay)
     * @return Amount withdrawn
     */
    function emergencyWithdraw() external returns (uint256) {
        MainStorage storage $ = _getMainStorage();
        uint256 amount = $.userBalances[msg.sender];

        require(amount > 0, "No balance to withdraw");

        // Clear withdrawal request if any
        delete _getWithdrawalStorage().withdrawalRequests[msg.sender];

        // Update balances
        $.userBalances[msg.sender] = 0;
        $.totalDeposits -= amount;

        // Transfer tokens to user
        require($.token.transfer(msg.sender, amount), "Transfer failed");

        emit EmergencyWithdrawal(msg.sender, amount);
        return amount;
    }

    /**
     * @dev Authorize upgrade
     * @param newImplementation Address of new implementation
     */
    function _authorizeUpgrade(
        address newImplementation
    ) internal override onlyRole(UPGRADER_ROLE) {
        require(newImplementation != address(0), "Invalid implementation");
    }

    // Events
    event Initialized(
        address indexed token,
        address indexed admin,
        uint256 depositFee
    );
    event V2Initialized();
    event V3Initialized();
    event Deposited(
        address indexed user,
        uint256 amount,
        uint256 fee,
        uint256 amountAfterFee
    );
    event Withdrawn(address indexed user, uint256 amount);
    event YieldRateUpdated(uint256 newRate);
    event YieldClaimed(address indexed user, uint256 amount);
    event DepositsPaused();
    event DepositsUnpaused();
    event WithdrawalDelayUpdated(uint256 newDelay);
    event WithdrawalRequested(
        address indexed user,
        uint256 amount,
        uint256 requestTime
    );
    event WithdrawalExecuted(address indexed user, uint256 amount);
    event EmergencyWithdrawal(address indexed user, uint256 amount);
}

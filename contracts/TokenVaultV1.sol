// SPDX-License-Identifier: MIT
pragma solidity 0.8.22;

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @title TokenVaultV1
 * @dev Version 1 of upgradeable TokenVault with deposit/withdrawal and fee management
 * Uses UUPS proxy pattern for secure upgradability
 */
contract TokenVaultV1 is
    Initializable,
    UUPSUpgradeable,
    AccessControlUpgradeable
{
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    /// @custom:storage-location erc7201:TokenVault.main
    struct MainStorage {
        IERC20 token;
        address admin;
        uint256 depositFee; // In basis points (e.g., 500 = 5%)
        mapping(address user => uint256 amount) userBalances;
        uint256 totalDeposits;
    }

    // keccak256(abi.encode(uint256(keccak256("TokenVault.main")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant MAIN_STORAGE_LOCATION =
        0x3b1ff73c4fe8c25f9d16fa8df9fef6aa5c2825c2f0e63ee08b8ee1c0c6c0ca00;

    /**
     * @dev Get main storage reference
     */
    function _getMainStorage() internal pure returns (MainStorage storage $) {
        assembly {
            $.slot := MAIN_STORAGE_LOCATION
        }
    }

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev Initialize TokenVault with configuration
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

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(UPGRADER_ROLE, _admin);

        emit Initialized(_token, _admin, _depositFee);
    }

    /**
     * @dev Deposit tokens into the vault
     * @param amount Amount of tokens to deposit
     */
    function deposit(uint256 amount) external {
        require(amount > 0, "Deposit amount must be greater than 0");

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

        emit Deposited(msg.sender, amount, fee, amountAfterFee);
    }

    /**
     * @dev Withdraw tokens from the vault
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
        return "V1";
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
    event Deposited(
        address indexed user,
        uint256 amount,
        uint256 fee,
        uint256 amountAfterFee
    );
    event Withdrawn(address indexed user, uint256 amount);
}

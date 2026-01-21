TokenVault UUPS Proxy System
-----------------------------
Production-grade upgradeable smart contract using UUPS proxy pattern.

-V1: Deposits, withdrawals, fees 
-V2: Yield generation, pause 
-V3: Withdrawal delays, emergency mechanics

Setup
-------
bash commands:

npm install          # Install
npm run compile      # Compile
npm test            # Run tests (58 passing)


bash Commands
-------------
npm test                                    # All tests
npx hardhat test test/TokenVaultV1.test.js # V1 tests
npx hardhat test test/upgrade-v1-to-v2.test.js  # V1→V2
npx hardhat test test/upgrade-v2-to-v3.test.js  # V2→V3
npx hardhat test test/security.test.js     # Security
npm run deploy-v1                           # Deploy V1
npm run upgrade-v2 <PROXY>                  # Upgrade V2
npm run upgrade-v3 <PROXY>                  # Upgrade V3


Functions
----------
**V1**: `initialize()` `deposit()` `withdraw()` `balanceOf()` `totalDeposits()` `getDepositFee()` `getImplementationVersion()`

**V2**: + `setYieldRate()` `claimYield()` `getUserYield()` `pauseDeposits()` `unpauseDeposits()` `isDepositsPaused()`

**V3**: + `setWithdrawalDelay()` `requestWithdrawal()` `executeWithdrawal()` `getWithdrawalRequest()` `emergencyWithdraw()`


Docker
--------
bash commands:
--------------
docker build -t token-vault:latest -f Dockerfile .
docker run --rm token-vault:latest


Deployment Flow
-----------------
1. Deploy V1 → get proxy address
2. Upgrade to V2 → state preserved, yield enabled
3. Upgrade to V3 → state preserved, delays enabled

Proxy address stays constant. All data survives.

Key Features
-------------
- Isolated storage (no slot collisions)
- State preservation across all upgrades
- Role-based access control
- Reinitialization attack prevention
- Emergency withdrawal mechanism
- Comprehensive 58-test suite


License:

MIT

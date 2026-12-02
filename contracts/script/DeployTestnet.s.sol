// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {BasisSession} from "../src/BasisSession.sol";
import {BasisVault} from "../src/BasisVault.sol";
import {ReferencePool, ReferenceFactory, ReferenceRouter} from "../src/ReferenceMarket.sol";
import {MockERC20} from "../test/Mocks.sol";

interface Vm2 {
    function envAddress(string calldata) external view returns (address);
    function envUint(string calldata) external view returns (uint256);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
    function addr(uint256 privateKey) external pure returns (address);
}

/// @notice One-shot HSK testnet deployment. HSKChain Testnet has no HSKSwap
///         pool, so this deploys a reference market alongside the protocol:
///         a 6-decimal quote token, an 18-decimal risk token, a factory + pool
///         the session reads its price from, and a constant-product router that
///         writes the post-trade price back into the pool.
///         The router's keeper can move the venue to the live exchange price,
///         the way outside arbitrageurs would, so a spread can converge.
/// @dev Required environment:
///        PRIVATE_KEY     deployer/owner key
///        AGENT_ADDRESS   the wallet the agent signs with
///      Optional: MAX_TRADE_QUOTE, MIN_EDGE_BPS, ... (same names as mainnet)
contract DeployTestnet {
    Vm2 constant vm = Vm2(address(uint160(uint256(keccak256("hevm cheat code")))));

    // 0.08 quote per risk, matching the mainnet WHSK/USDT level.
    uint256 constant PRICE_1E18 = 0.08e18;
    uint256 constant POOL_DEPTH_QUOTE = 8_000e6; // USDT side of the reference pool
    uint256 constant POOL_DEPTH_RISK = 100_000e18; // WHSK side of the reference pool

    struct Deployment {
        address quote;
        address risk;
        address factory;
        address pool;
        address router;
        address session;
        address vault;
    }

    function run() external returns (Deployment memory d) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address agent = vm.envAddress("AGENT_ADDRESS");

        vm.startBroadcast(pk);

        // --- reference market -------------------------------------------------
        d.quote = address(new MockERC20("Test USD", "USDT", 6));
        d.risk = address(new MockERC20("Wrapped HSK", "WHSK", 18));

        d.factory = address(new ReferenceFactory());

        // token0 = risk, token1 = quote, the same ordering the mainnet
        // WHSK/USDT pool has, so slot0 means the same thing on both venues.
        d.pool = address(new ReferencePool(d.risk, d.quote, 3000));
        ReferencePool(d.pool).setPrice(PRICE_1E18);
        ReferenceFactory(d.factory).setPool(d.quote, d.risk, 3000, d.pool);

        d.router = address(new ReferenceRouter(d.factory, d.risk, d.quote, d.pool, agent));
        MockERC20(d.quote).mint(d.router, POOL_DEPTH_QUOTE);
        MockERC20(d.risk).mint(d.router, POOL_DEPTH_RISK);

        // --- protocol ---------------------------------------------------------
        d.session = address(new BasisSession(d.quote, d.risk, d.router, d.factory, 3000));
        BasisSession(d.session).setAgent(agent);
        BasisSession(d.session).setPolicy(
            BasisSession.Policy({
                maxTradeQuoteRaw: _envOr("MAX_TRADE_QUOTE", 2e6),
                minEdgeBps: uint16(_envOr("MIN_EDGE_BPS", 100)),
                maxDrawdownBps: uint16(_envOr("MAX_DRAWDOWN_BPS", 500)),
                dailyLossLimitBps: uint16(_envOr("DAILY_LOSS_LIMIT_BPS", 200)),
                maxBasisBps: uint16(_envOr("MAX_BASIS_BPS", 2000)),
                stopBps: uint16(_envOr("STOP_BPS", 120)),
                exitSlippageBps: uint16(_envOr("EXIT_SLIPPAGE_BPS", 100)),
                maxFairDeviationBps: 200,
                cooldownSec: uint32(_envOr("COOLDOWN_SEC", 30)),
                fairMaxAgeSec: uint32(_envOr("FAIR_MAX_AGE_SEC", 60)),
                validUntil: uint64(block.timestamp + _envOr("VALID_DAYS", 14) * 1 days)
            })
        );

        // --- capital ----------------------------------------------------------
        // 100 test USDT: 20 into the vault, 15 of those allocated to the session
        // as working capital, the rest left in the vault.
        d.vault = address(new BasisVault(d.quote, deployer, deployer, agent));
        BasisVault(d.vault).setRoles(deployer, deployer, agent, d.session);

        MockERC20(d.quote).mint(deployer, 100e6);
        MockERC20(d.quote).approve(d.vault, 20e6);
        BasisVault(d.vault).deposit(20e6);
        BasisVault(d.vault).allocate(15e6);

        // Open the session only after the first deposit, so the drawdown and
        // daily-loss baselines start against real capital.
        BasisSession(d.session).startSession();

        vm.stopBroadcast();
    }

    function _envOr(string memory key, uint256 fallbackValue) internal view returns (uint256) {
        try vm.envUint(key) returns (uint256 v) {
            return v;
        } catch {
            return fallbackValue;
        }
    }
}

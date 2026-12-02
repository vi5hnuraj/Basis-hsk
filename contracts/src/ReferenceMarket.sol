// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IMarketToken {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function mint(address to, uint256 amount) external;
}

/// @notice V3-shaped pool whose slot0 price is real: the router writes it after
///         every swap, so a trade moves the price the agent reads next.
contract ReferencePool {
    address public immutable token0; // risk token
    address public immutable token1; // quote token
    uint24 public immutable fee;
    uint160 public sqrtPriceX96;
    uint256 public liquidity = 1e18;

    constructor(address risk, address quote, uint24 fee_) {
        token0 = risk;
        token1 = quote;
        fee = fee_;
    }

    function setSqrtPrice(uint160 s) external {
        sqrtPriceX96 = s;
    }

    /// @notice quote per risk, 1e18 scaled.
    function setPrice(uint256 price1e18) external {
        sqrtPriceX96 = uint160((_sqrt(price1e18) * (2 ** 96)) / 1e15);
    }

    function slot0()
        external
        view
        returns (uint160, int24, uint16, uint16, uint16, uint8, bool)
    {
        return (sqrtPriceX96, 0, 0, 0, 0, 0, true);
    }

    function _sqrt(uint256 x) internal pure returns (uint256 z) {
        if (x == 0) return 0;
        z = x;
        uint256 y = (x + 1) / 2;
        while (y < z) {
            z = y;
            y = (x / y + y) / 2;
        }
    }
}

contract ReferenceFactory {
    mapping(address => mapping(address => mapping(uint24 => address))) public pools;

    function setPool(address tokenA, address tokenB, uint24 fee, address pool) external {
        pools[tokenA][tokenB][fee] = pool;
        pools[tokenB][tokenA][fee] = pool;
    }

    function getPool(address tokenA, address tokenB, uint24 fee) external view returns (address) {
        return pools[tokenA][tokenB][fee];
    }
}

/// @notice SwapRouter02 stand-in with a real price: constant product on its own
///         reserves, and it writes the post-trade price back into the pool.
/// @dev `rebalanceToPrice` is the keeper's entry point. On a live pool other
///      traders pull a stale price toward the market; here a keeper does it, so
///      a spread the agent enters can actually converge while it holds.
contract ReferenceRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    address public immutable factory;
    address public immutable WETH9; // risk token (WHSK)
    address public immutable pool;
    address public immutable quoteToken;
    address public immutable keeper;

    constructor(address factory_, address risk_, address quote_, address pool_, address keeper_) {
        factory = factory_;
        WETH9 = risk_;
        quoteToken = quote_;
        pool = pool_;
        keeper = keeper_;
    }

    modifier onlyKeeper() {
        require(msg.sender == keeper, "KEEPER");
        _;
    }

    function exactInputSingle(ExactInputSingleParams calldata p) external payable returns (uint256 amountOut) {
        uint256 reserveIn = IMarketToken(p.tokenIn).balanceOf(address(this));
        uint256 reserveOut = IMarketToken(p.tokenOut).balanceOf(address(this));
        require(p.amountIn > 0 && reserveIn > 0 && reserveOut > 0, "LIQUIDITY");

        IMarketToken(p.tokenIn).transferFrom(msg.sender, address(this), p.amountIn);

        uint256 amountInWithFee = p.amountIn * 997;
        amountOut = (reserveOut * amountInWithFee) / (reserveIn * 1000 + amountInWithFee);
        require(amountOut >= p.amountOutMinimum, "SLIPPAGE");
        require(amountOut < reserveOut, "LIQUIDITY");

        IMarketToken(p.tokenOut).transfer(p.recipient, amountOut);
        _syncPrice();
    }

    function quoteOut(address tokenIn, address tokenOut, uint256 amountIn) external view returns (uint256) {
        uint256 reserveIn = IMarketToken(tokenIn).balanceOf(address(this));
        uint256 reserveOut = IMarketToken(tokenOut).balanceOf(address(this));
        uint256 amountInWithFee = amountIn * 997;
        return (reserveOut * amountInWithFee) / (reserveIn * 1000 + amountInWithFee);
    }

    /// @notice The price the pool would report right now, 1e18 scaled.
    function markPrice() public view returns (uint256) {
        uint256 quoteRaw = IMarketToken(quoteToken).balanceOf(address(this));
        uint256 riskRaw = IMarketToken(WETH9).balanceOf(address(this));
        if (riskRaw == 0) return 0;
        return (quoteRaw * 1e30) / riskRaw;
    }

    /// @notice Moves the venue to `targetPrice1e18` (quote per risk) the way an
    ///         outside arbitrageur would: reserves rebalance along the same
    ///         product, the price the pool reports follows.
    function rebalanceToPrice(uint256 targetPrice1e18) external onlyKeeper {
        require(targetPrice1e18 > 0, "PRICE");
        uint256 quoteRaw = IMarketToken(quoteToken).balanceOf(address(this));
        uint256 riskRaw = IMarketToken(WETH9).balanceOf(address(this));
        require(quoteRaw > 0 && riskRaw > 0, "LIQUIDITY");

        uint256 k = quoteRaw * riskRaw;
        // price1e18 = quoteRaw * 1e30 / riskRaw for an 18/6 pair, so the raw
        // quote/risk ratio that produces it is targetPrice1e18 / 1e30.
        uint256 newQuote = _sqrt((k * targetPrice1e18) / 1e30);
        uint256 newRisk = k / newQuote;

        if (newQuote > quoteRaw) {
            IMarketToken(quoteToken).mint(address(this), newQuote - quoteRaw);
        } else if (quoteRaw > newQuote) {
            IMarketToken(quoteToken).transfer(address(0xdEaD), quoteRaw - newQuote);
        }
        if (newRisk > riskRaw) {
            IMarketToken(WETH9).mint(address(this), newRisk - riskRaw);
        } else if (riskRaw > newRisk) {
            IMarketToken(WETH9).transfer(address(0xdEaD), riskRaw - newRisk);
        }

        ReferencePool(pool).setPrice(targetPrice1e18);
    }

    function _syncPrice() internal {
        uint256 price = markPrice();
        if (price > 0) ReferencePool(pool).setPrice(price);
    }

    function _sqrt(uint256 x) internal pure returns (uint256 z) {
        if (x == 0) return 0;
        z = x;
        uint256 y = (x + 1) / 2;
        while (y < z) {
            z = y;
            y = (x / y + y) / 2;
        }
    }
}

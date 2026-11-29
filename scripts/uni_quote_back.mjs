import { createPublicClient, http, parseAbi, formatUnits } from 'viem';
import { celo } from 'viem/chains';
const c = createPublicClient({ chain: celo, transport: http('https://forno.celo.org') });
const QUOTER='0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8';
const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const CELO='0x471EcE3750Da237f93B8E339c536989b8978a438';
const quoterAbi = parseAbi(['function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)']);
for (const amtIn of [74459n, 70000n, 50000n]) {
  for (const fee of [100, 500, 3000]) {
    try {
      const r = await c.simulateContract({ address: QUOTER, abi: quoterAbi, functionName: 'quoteExactInputSingle',
        args: [{ tokenIn: USDT, tokenOut: CELO, amountIn: amtIn, fee, sqrtPriceLimitX96: 0n }] });
      console.log(`in=${formatUnits(amtIn,6)} USDT fee=${fee} -> ${formatUnits(r.result[0],18)} CELO`);
    } catch (e) { console.log(`in=${formatUnits(amtIn,6)} USDT fee=${fee} -> ERR ${(e.shortMessage||'').slice(0,50)}`); }
  }
}

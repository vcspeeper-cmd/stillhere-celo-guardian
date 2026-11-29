import 'dotenv/config';
import { formatUnits } from 'viem';
import { budgetAtomic, corridors } from '../src/config.js';
import type { Corridor } from '../src/config.js';
import { Textile } from '../src/integrations/textile.js';

const symbol = (process.argv[2] ?? 'wARS') as Corridor;
const usdt = process.argv[3] ?? '2';
if (!(symbol in corridors)) {
  console.error(`Unsupported corridor "${symbol}". Choose one of: ${Object.keys(corridors).join(', ')}`);
  process.exit(1);
}

const textile = new Textile(fetch, process.env.TEXTILE_API_KEY);
const quote = await textile.previewCorridorQuote(symbol, budgetAtomic(usdt));
if (quote.status === 'no_quote') {
  console.log(JSON.stringify({ corridor: symbol, usdt, status: quote.status, reason: quote.reason }, null, 2));
} else {
  const formatted = formatUnits(BigInt(quote.buyAmount), corridors[symbol].decimals);
  console.log(JSON.stringify({
    corridor: symbol,
    usdt,
    status: quote.status,
    takerPaysAtomic: quote.takerPays,
    buyAmountAtomic: quote.buyAmount,
    buyAmountFormatted: `${formatted} ${symbol}`,
    feeAmountAtomic: quote.feeAmount,
  }, null, 2));
}

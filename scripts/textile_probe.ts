import { Textile } from '../src/integrations/textile.js';
const t = new Textile();
for (const sym of ['wARS','wBRL','cNGN','IDRX','wMXN','wCOP'] as const) {
  for (const amt of [300000n, 500000n, 1000000n, 2000000n]) {
    try {
      const r: any = await t.previewCorridorQuote(sym, amt);
      if (r.status === 'preview') {
        console.log(sym, amt.toString(), 'PREVIEW buy=' + r.buyAmount, 'rateRay=' + r.rateRay, 'avail=' + (r.availableSellAmount ?? '-'));
        break;
      } else {
        console.log(sym, amt.toString(), 'NO_QUOTE', r.reason, 'avail=' + (r.availableSellAmount ?? '-'));
      }
    } catch(e:any){ console.log(sym, amt.toString(), 'ERR', String(e.message).slice(0,90)); break; }
  }
}

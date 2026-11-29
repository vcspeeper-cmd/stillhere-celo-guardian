// Does either wallet hold ANY of Celo's 20 registered fee currencies?
// If yes, we can pay the Textile fill's gas with it and the fill completes
// without a single extra wei of CELO.
import { createPublicClient, http, erc20Abi, formatUnits } from 'viem';
import { celo } from 'viem/chains';
const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org', { timeout: 12000 }) });
const W = { agent: '0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b', benef: '0xbb76AEDaF8eac3dE4fDb29D96AbB4DFbA08E783f' };
const fc = [
 ['0x765DE816845861e75A25fCA122bb6898B8B1282a','USDm'],['0xD8763CBa276a3738E6DE85b4b3bF5FDed6D6cA73','EURm'],
 ['0xe8537a3d056DA446677B9E9d6c5dB704EaAb4787','BRLm'],['0x73F93dcc49cB8A239e2032663e9475dd5ef29A08','XOFm'],
 ['0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72','USDt18'],['0xD221812de1BD094f35587EE8E174B07B6167D9Af','WETH'],
 ['0x456a3D042C0DbD3db53D5489e98dFb038553B0d0','KESm'],['0x105d4A9306D2E55a71d2Eb95B81553AE1dC20d7B','PHPm'],
 ['0x8A567e2aE79CA692Bd748aB832081C45de4041eA','COPm'],['0xfAeA5F3404bbA20D3cc2f8C4B0A888F55a3c7313','GHSm'],
 ['0xCCF663b1fF11028f0b19058d0f7B674004a40746','GBPm'],['0x4c35853A3B4e647fD266f4de678dCc8fEC410BF6','ZARm'],
 ['0xff4Ab19391af240c311c54200a492233052B6325','CADm'],['0xb55a79F398E759E43C95b979163f30eC87Ee131D','CHFm'],
 ['0xE2702Bd97ee33c88c8f6f92DA3B733608aa76F71','NGNm'],['0xc45eCF20f3CD864B32D9794d6f76814aE8892e20','JPYm'],
 ['0x0357EE22278c922e1D36cFe6b899269b161880C4','USAT'],['0x857BF24e29da0773687E804a743c2E421a394C16','XAUt0'],
 ['0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B','USDC-adapter'],['0x7175504C455076F15c04A2f90a8e352281F492F9','adapter20'],
 ['0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e','USDT6'],['0xcebA9300f2b948710d2653dD7B07f33A8B32118C','USDC'],
 ['0xd76f5faf6888e24d9f04bf92a0c8b921fe4390e0','wARS'],['0x471EcE3750Da237f93B8E339c536989b8978a438','CELO-erc20'],
];
let any = false;
for (const [addr, sym] of fc) {
  for (const [who, w] of Object.entries(W)) {
    try {
      const v = await pub.readContract({ address: addr, abi: erc20Abi, functionName: 'balanceOf', args: [w] });
      if (v > 0n) {
        let d = 18; try { d = Number(await pub.readContract({ address: addr, abi: erc20Abi, functionName: 'decimals' })); } catch {}
        any = true; console.log('HIT', sym.padEnd(14), who.padEnd(6), formatUnits(v, d));
      }
    } catch {}
  }
}
console.log(any ? '^^ non-zero fee-currency holdings' : 'NO fee-currency token held by either wallet');

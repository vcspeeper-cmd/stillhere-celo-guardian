import type { Address } from "viem";
import {
  CHAIN_ID,
  CONTRACTS,
  DISPATCH_PATH,
  REGISTRATION_PATH,
  WELLNESS_PATH,
} from "../config.js";
import type { Config } from "../config.js";

export function buildRegistrationMetadata(config: Config, baseUrl: string) {
  const origin = baseUrl.replace(/\/$/, "");
  const id = config.e.ERC8004_AGENT_ID;
  const wallet = config.e.X402_PAY_TO;
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: "StillHere Guardian Agent",
    description:
      "Autonomous solo-living safety check-in & emergency settlement guardian on Celo mainnet (Self Agent ID + Altana Smart Wallet + Textile FX + Agent Vault).",
    image: `${origin}/icon.svg`,
    services: [
      { name: "web", endpoint: `${origin}/` },
      {
        name: "x402-wellness",
        endpoint: `${origin}${WELLNESS_PATH}`,
        version: "2.0",
      },
      {
        name: "x402-dispatch",
        endpoint: `${origin}${DISPATCH_PATH}`,
        version: "2.0",
      },
    ],
    x402Support: true,
    active: true,
    supportedTrust: ["reputation", "crypto-economic"],
    registrations: id
      ? [
          {
            agentId: Number(id),
            agentRegistry: `eip155:${CHAIN_ID}:${CONTRACTS.identity}`,
          },
        ]
      : [],
    ...(wallet ? { payTo: wallet as Address } : {}),
    metadataUri: `${origin}${REGISTRATION_PATH}`,
    attributionCode: config.code,
  };
}

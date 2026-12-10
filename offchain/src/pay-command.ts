import type { Chain } from "./chain/chain.js";
import { Refusal } from "./refusal.js";
import type { WalletContext } from "./transactions.js";
import type { Vault } from "./vault.js";

export type PayCommand = {
  chain: Chain;
  vault: Vault;
  wallet: WalletContext;
  networkMagic: number;
  to: string;
  amount: string;
  timeoutSeconds: number;
};

export const runPay = async (_command: PayCommand): Promise<void> => {
  throw new Refusal("a payment is not available in this version");
};

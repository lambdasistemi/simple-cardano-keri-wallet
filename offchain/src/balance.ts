import type { Chain, ChainOutput } from "./chain/chain.js";
import type { CheckpointState } from "./checkpoint.js";
import type { WalletContext } from "./transactions.js";

export type Balance = {
  address: string;
  outputs: ChainOutput[];
  checkpoint: CheckpointState;
};

export const readBalance = async (_deps: {
  chain: Chain;
  wallet: WalletContext;
}): Promise<Balance> => {
  throw new Error("not implemented: readBalance");
};

/** The text `sckw balance` prints. */
export const formatBalance = (_balance: Balance): string => {
  throw new Error("not implemented: formatBalance");
};

import type { Chain } from "./chain/chain.js";
import type { Vault } from "./vault.js";
import type {
  buildMerge,
  buildPayment,
  WalletContext,
} from "./transactions.js";

/** The wallet app that signs: it is shown the text and answers with the 64 bytes of the Ed25519 signature. */
export type Approver = { approve(text: Uint8Array): Promise<Uint8Array> };

export type PayDeps = {
  chain: Chain;
  vault: Vault;
  wallet: WalletContext;
  approver: Approver;
  /** One line for the person at the terminal. */
  report: (line: string) => void;
  /** How long to wait between two looks at the chain while a transaction confirms. */
  pollMilliseconds?: number;
  /** The transaction builders; the program's own unless a test watches what is built and when. */
  builders?: {
    buildMerge: typeof buildMerge;
    buildPayment: typeof buildPayment;
  };
};

export type PayResult = { transactionId: string; merges: string[] };

export const pay = async (
  _deps: PayDeps,
  _request: { to: string; amount: bigint },
): Promise<PayResult> => {
  throw new Error("not implemented: pay");
};

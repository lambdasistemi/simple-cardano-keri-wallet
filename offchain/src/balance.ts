import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { Chain, ChainOutput, Tip } from "./chain/chain.js";
import {
  describeCheckpoint,
  judgeCheckpoint,
  representativeAsset,
  type CheckpointState,
} from "./checkpoint.js";
import { Refusal } from "./refusal.js";
import type { WalletContext } from "./transactions.js";

export type Balance = {
  /** The chain tip the answer was read at. */
  tip: Tip;
  address: string;
  outputs: ChainOutput[];
  checkpoint: CheckpointState;
};

/**
 * The output that holds the identity's representative asset, after checking that it sits at the checkpoint credential the
 * wallet was configured with. No value is ever taken from the candidate output itself.
 */
export const checkpointHolder = async (
  chain: Chain,
  wallet: WalletContext,
): Promise<ChainOutput | undefined> => {
  const asset = representativeAsset(wallet.parameters);
  const holders = await chain.holdersOf(asset.policy, asset.name);
  const [holder] = holders;
  if (holder === undefined) return undefined;
  const credential =
    C.Address.from_bech32(holder.address)
      .payment_cred()
      ?.to_scripthash()
      ?.to_hex() ?? "none";
  if (credential !== wallet.parameters.checkpointCredential)
    throw new Refusal(
      `the live holder of the identity's representative asset sits at credential ${credential}, not at the configured checkpoint credential ${wallet.parameters.checkpointCredential}: correct "checkpoint-credential" in the wallet settings`,
    );
  return holder;
};

export const readBalance = async (deps: {
  chain: Chain;
  wallet: WalletContext;
}): Promise<Balance> => {
  const holder = await checkpointHolder(deps.chain, deps.wallet);
  const tip = await deps.chain.tip();
  const outputs = await deps.chain.outputsAt(deps.wallet.address);
  return {
    tip,
    address: deps.wallet.address,
    outputs,
    checkpoint: judgeCheckpoint(
      holder,
      deps.wallet.parameters,
      tip.timeMilliseconds,
    ),
  };
};

/** The text `sckw balance` prints. */
export const formatBalance = (balance: Balance): string =>
  [
    `wallet address: ${balance.address}`,
    "outputs:",
    ...(balance.outputs.length === 0
      ? ["  none"]
      : [...balance.outputs]
          .sort(
            (a, b) =>
              a.reference.transactionId.localeCompare(
                b.reference.transactionId,
              ) || a.reference.index - b.reference.index,
          )
          .map(
            (o) =>
              `  ${o.reference.transactionId}#${o.reference.index}  ${o.lovelace} lovelace` +
              o.assets
                .map((a) => `  + ${a.quantity} ${a.policy}.${a.name}`)
                .join("") +
              (o.datumHash !== undefined
                ? "  (unspendable: it carries a datum hash, and only its sender knows the datum)"
                : ""),
          )),
    `checkpoint: ${describeCheckpoint(balance.checkpoint)}`,
    `chain tip: slot ${balance.tip.slot} (${new Date(balance.tip.timeMilliseconds).toISOString().replace(".000", "")})`,
    "",
  ].join("\n");

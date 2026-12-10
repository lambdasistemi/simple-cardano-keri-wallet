import type { ChainOutput } from "./chain/chain.js";
import type { WalletParameters } from "./layouts/wallet-address.js";

/** Why a checkpoint does not allow a payment now. */
export type Reason =
  | { kind: "frozen" }
  | { kind: "poisoned" }
  | { kind: "too-young"; untilMilliseconds: number }
  | { kind: "awaiting-termination" }
  | { kind: "no-checkpoint" }
  | { kind: "unreadable" };

export type CheckpointState =
  | { usable: true; key: string }
  | { usable: false; reasons: Reason[] };

/** The policy and the name of the asset the identity's checkpoint holds, computed from the wallet's parameters. */
export const representativeAsset = (
  _parameters: WalletParameters,
): { policy: string; name: string } => {
  throw new Error("not implemented: representativeAsset");
};

/** What the script would judge of the output that holds the representative asset, at a time in milliseconds. */
export const judgeCheckpoint = (
  _holder: ChainOutput | undefined,
  _parameters: WalletParameters,
  _nowMilliseconds: number,
): CheckpointState => {
  throw new Error("not implemented: judgeCheckpoint");
};

/** One line saying what the state allows, for a person. */
export const describeCheckpoint = (_state: CheckpointState): string => {
  throw new Error("not implemented: describeCheckpoint");
};

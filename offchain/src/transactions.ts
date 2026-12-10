import type { ChainOutput, ChainParameters, Tip } from "./chain/chain.js";
import type { StakePart, WalletParameters } from "./layouts/wallet-address.js";

/** What the program knows of the wallet it spends from. */
export type WalletContext = {
  parameters: WalletParameters;
  stake?: StakePart;
  /** The compiled code of the script, from the blueprint, before the parameters are applied. */
  compiledCode: string;
  address: string;
};

/** Every fact a transaction is built from: nothing else is read while building. */
export type Facts = {
  wallet: WalletContext;
  chain: ChainParameters;
  tip: Tip;
  /** The vault's address and its key-locked outputs, which pay the fee and stand as collateral. */
  vault: { address: string; outputs: ChainOutput[] };
  /** The output that holds the representative asset, spent by nobody and read as a reference input. */
  checkpoint: ChainOutput;
};

/** A transaction before the vault signs it. */
export type Unsigned = {
  hex: string;
  id: string;
  /** The position of the output that goes to the destination, and of the change to the wallet when there is one. */
  paymentIndex?: number;
  changeIndex?: number;
  fee: bigint;
};

/** The execution budget the script is given while building; evaluation tells the real one. */
export type Budget = { memory: bigint; steps: bigint };

export const buildMerge = (
  _facts: Facts,
  _merged: ChainOutput[],
  _budget?: Budget,
): Unsigned => {
  throw new Error("not implemented: buildMerge");
};

export const buildPayment = (
  _facts: Facts,
  _spent: ChainOutput,
  _payment: { to: string; amount: bigint },
  _signature: Uint8Array,
  _budget?: Budget,
): Unsigned => {
  throw new Error("not implemented: buildPayment");
};

/** The same transaction with the vault's witness added, ready to submit. */
export const signUnsigned = (
  _unsigned: Unsigned,
  _witness: { publicKey: Uint8Array; signature: Uint8Array },
): string => {
  throw new Error("not implemented: signUnsigned");
};

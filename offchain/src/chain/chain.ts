export type Reference = { transactionId: string; index: number };

export type Asset = { policy: string; name: string; quantity: bigint };

/** An unspent output as the chain index reports it. */
export type ChainOutput = {
  reference: Reference;
  address: string;
  lovelace: bigint;
  assets: Asset[];
  /** The CBOR of the inline datum, in hexadecimal. */
  datum?: string;
  /** The hash of a datum the output does not carry: spending it needs that datum, which only its sender can supply. */
  datumHash?: string;
  /** The compiled script an output carries, in hexadecimal, with its language. */
  referenceScript?: { language: string; bytes: string };
};

export type ChainParameters = {
  epoch: number;
  minFeeA: bigint;
  minFeeB: bigint;
  maxTransactionSize: number;
  coinsPerUtxoByte: bigint;
  priceMemory: number;
  priceSteps: number;
  collateralPercent: number;
  maxExecutionMemory: bigint;
  maxExecutionSteps: bigint;
  maxValueSize: number;
  refScriptFeePerByte: number;
  plutusV3CostModel: number[];
};

export type Tip = { slot: number; timeMilliseconds: number };

export type Budget = { index: number; memory: bigint; steps: bigint };

/** What evaluation says about a transaction: the budget of each spend, or the reason the script refused. */
export type Evaluation =
  | { ok: true; budgets: Budget[] }
  | { ok: false; reason: string };

/** Everything the program asks of the chain, behind one interface. */
export interface Chain {
  tip(): Promise<Tip>;
  parameters(): Promise<ChainParameters>;
  outputsAt(address: string): Promise<ChainOutput[]>;
  /** The outputs that hold the asset: at most one for a non-fungible representative asset. */
  holdersOf(policy: string, name: string): Promise<ChainOutput[]>;
  /** The outputs that hold any asset of the policy. */
  holdersOfPolicy(policy: string): Promise<ChainOutput[]>;
  evaluate(transactionHex: string): Promise<Evaluation>;
  submit(transactionHex: string): Promise<string>;
  /** The number of confirmations of a transaction, zero while it is only known to the mempool or not at all. */
  confirmations(transactionId: string): Promise<number>;
}

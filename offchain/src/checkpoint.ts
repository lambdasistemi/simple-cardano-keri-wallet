import { blake2b } from "@noble/hashes/blake2b";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { ChainOutput } from "./chain/chain.js";
import { decodeKey } from "./layouts/cesr.js";
import { fromHex, hex, utf8 } from "./layouts/bytes.js";
import {
  constr,
  encodePlutusData,
  plutusDataFromDetailed,
  type PlutusData,
} from "./layouts/plutus-data.js";
import type { WalletParameters } from "./layouts/wallet-address.js";

/** Why a checkpoint does not allow a payment now. */
export type Reason =
  | { kind: "frozen" }
  | { kind: "poisoned" }
  | { kind: "too-young"; untilMilliseconds: number }
  | { kind: "awaiting-termination" }
  | { kind: "no-checkpoint" }
  | { kind: "unsupported-keys" }
  | { kind: "unreadable" };

export type CheckpointState =
  | { usable: true; key: string }
  | { usable: false; reasons: Reason[] };

const hash = (bytes: Uint8Array): string => hex(blake2b(bytes, { dkLen: 32 }));

/** The registry's name: the hash of the serialised preimage of its state token, the seed and the release's application policy. */
export const registryName = (parameters: WalletParameters): string =>
  hash(
    encodePlutusData(
      constr(
        0,
        constr(
          0,
          fromHex(parameters.seed.transactionId),
          BigInt(parameters.seed.index),
        ),
        fromHex(parameters.applicationPolicy),
      ),
    ),
  );

/**
 * The policy and the name of the asset the identity's checkpoint holds. The name is the hash of the serialised
 * preimage of the registry's state token (the seed and the release's application policy) and then of the registry token and the identifier, as the
 * consumer rule of the pinned release writes them.
 */
export const representativeAsset = (
  parameters: WalletParameters,
): { policy: string; name: string } => {
  const state = registryName(parameters);
  const name = hash(
    encodePlutusData(
      constr(
        1,
        constr(0, fromHex(parameters.statePolicy), fromHex(state)),
        utf8(parameters.identifier),
      ),
    ),
  );
  return { policy: parameters.statePolicy, name };
};

// ------------------------------------------------------------------ the datum, read the way the consumer rule reads it

type Node = any;

const isConstr = (n: Node, index: number, fields?: number): boolean =>
  n &&
  Number(n.constructor) === index &&
  Array.isArray(n.fields) &&
  (fields === undefined || n.fields.length === fields);

const flag = (n: Node): boolean | undefined =>
  isConstr(n, 0, 0) ? false : isConstr(n, 1, 0) ? true : undefined;
const nat = (n: Node): number | undefined =>
  n && typeof n.int !== "undefined" && BigInt(n.int) >= 0n
    ? Number(n.int)
    : undefined;
const bytes = (n: Node): string | undefined =>
  n && typeof n.bytes === "string" ? n.bytes : undefined;
const bytesList = (n: Node): string[] | undefined =>
  n &&
  Array.isArray(n.list) &&
  n.list.every((b: Node) => bytes(b) !== undefined)
    ? n.list.map((b: Node) => b.bytes)
    : undefined;
const weight = (n: Node): boolean =>
  isConstr(n, 0, 2) &&
  n.fields.every((f: Node) => typeof f.int !== "undefined");
const threshold = (
  n: Node,
): { unweighted: number } | { weighted: true } | undefined => {
  if (isConstr(n, 0, 1) && typeof n.fields[0].int !== "undefined")
    return { unweighted: Number(n.fields[0].int) };
  if (
    isConstr(n, 1, 1) &&
    Array.isArray(n.fields[0].list) &&
    n.fields[0].list.every(
      (clause: Node) => Array.isArray(clause.list) && clause.list.every(weight),
    )
  )
    return { weighted: true };
  return undefined;
};

/** Key digests with the threshold, as the datum holds them: the threshold is the datum's own data. */
export type DataKeys = { digests: string[]; threshold: PlutusData };

type Keys = {
  current: string[];
  threshold: { unweighted: number } | { weighted: true };
  /** The current keys and the next-key commitments, with the thresholds as data: what an attestation names. */
  data: { k: DataKeys; n: DataKeys };
};
const keyMaterial = (n: Node): Keys | undefined => {
  if (!isConstr(n, 0, 6)) return undefined;
  const [current, currentThreshold, next, nextThreshold, witnesses, toad] =
    n.fields;
  const keys = bytesList(current);
  const nextKeys = bytesList(next);
  const t = threshold(currentThreshold);
  if (
    keys === undefined ||
    t === undefined ||
    nextKeys === undefined ||
    threshold(nextThreshold) === undefined ||
    bytesList(witnesses) === undefined ||
    typeof toad.int === "undefined"
  )
    return undefined;
  return {
    current: keys,
    threshold: t,
    data: {
      k: {
        digests: keys,
        threshold: plutusDataFromDetailed(currentThreshold),
      },
      n: {
        digests: nextKeys,
        threshold: plutusDataFromDetailed(nextThreshold),
      },
    },
  };
};

type Decoded =
  | {
      form: "live";
      identifier: string;
      serial: bigint;
      frozen: boolean;
      poisoned: boolean;
      bornAt: number;
      keys: Keys;
    }
  | { form: "pending"; identifier: string };

const decode = (datum: string): Decoded | undefined => {
  let json: Node;
  try {
    json = JSON.parse(
      C.PlutusData.from_hex(datum).to_json(C.PlutusDatumSchema.DetailedSchema),
    );
  } catch {
    return undefined;
  }
  if (!isConstr(json, 1, 1)) return undefined;
  const form = json.fields[0];
  if (isConstr(form, 0, 9)) {
    const [aid, sn, epoch, poisoned, frozen, born, refund, topped, keys] =
      form.fields;
    const material = keyMaterial(keys);
    if (
      bytes(aid) === undefined ||
      nat(sn) === undefined ||
      nat(epoch) === undefined ||
      flag(poisoned) === undefined ||
      flag(frozen) === undefined ||
      nat(born) === undefined ||
      bytes(refund) === undefined ||
      flag(topped) === undefined ||
      material === undefined
    )
      return undefined;
    return {
      form: "live",
      identifier: bytes(aid)!,
      serial: BigInt(sn.int),
      poisoned: flag(poisoned)!,
      frozen: flag(frozen)!,
      bornAt: nat(born)!,
      keys: material,
    };
  }
  if (isConstr(form, 1, 3)) {
    const [aid, sn, epoch] = form.fields;
    if (
      bytes(aid) === undefined ||
      nat(sn) === undefined ||
      nat(epoch) === undefined
    )
      return undefined;
    return { form: "pending", identifier: bytes(aid)! };
  }
  return undefined;
};

/** What an attestation names of a live checkpoint: its identifier, the serial of its establishment event, its keys and its next-key commitments. */
export type Position = {
  aid: string;
  sn: bigint;
  k: DataKeys;
  n: DataKeys;
};

/** The position a live checkpoint datum holds, as the release reads it: nothing for any other shape, or for a termination pending. */
export const livePosition = (datum: string): Position | undefined => {
  const decoded = decode(datum);
  return decoded?.form === "live"
    ? {
        aid: decoded.identifier,
        sn: decoded.serial,
        k: decoded.keys.data.k,
        n: decoded.keys.data.n,
      }
    : undefined;
};

/** What the script would judge of the output that holds the representative asset, at a time in milliseconds. */
export const judgeCheckpoint = (
  holder: ChainOutput | undefined,
  parameters: WalletParameters,
  nowMilliseconds: number,
): CheckpointState => {
  const unusable = (...reasons: Reason[]): CheckpointState => ({
    usable: false,
    reasons,
  });
  if (holder === undefined) return unusable({ kind: "no-checkpoint" });
  const asset = representativeAsset(parameters);
  const holds = holder.assets
    .filter((a) => a.policy === asset.policy && a.name === asset.name)
    .reduce((n, a) => n + a.quantity, 0n);
  if (holds !== 1n) return unusable({ kind: "no-checkpoint" });
  const address = C.Address.from_bech32(holder.address);
  const script = C.EnterpriseAddress.from_address(address)
    ?.payment_cred()
    .to_scripthash()
    ?.to_hex();
  if (script !== parameters.checkpointCredential)
    return unusable({ kind: "no-checkpoint" });
  if (holder.datum === undefined) return unusable({ kind: "unreadable" });
  const datum = decode(holder.datum);
  if (
    datum === undefined ||
    datum.identifier !== hex(utf8(parameters.identifier))
  )
    return unusable({ kind: "unreadable" });
  if (datum.form === "pending")
    return unusable({ kind: "awaiting-termination" });
  const reasons: Reason[] = [];
  if (datum.frozen) reasons.push({ kind: "frozen" });
  if (datum.poisoned) reasons.push({ kind: "poisoned" });
  const until = datum.bornAt + parameters.windowMilliseconds;
  if (until > nowMilliseconds)
    reasons.push({ kind: "too-young", untilMilliseconds: until });
  if (reasons.length > 0) return { usable: false, reasons };
  // The script reads exactly one current key under an unweighted threshold of one, written as a code D key text.
  const [text, ...more] = datum.keys.current;
  if (
    text === undefined ||
    more.length > 0 ||
    !("unweighted" in datum.keys.threshold) ||
    datum.keys.threshold.unweighted !== 1
  )
    return unusable({ kind: "unsupported-keys" });
  const key = Buffer.from(text, "hex").toString("latin1");
  try {
    decodeKey(key);
  } catch {
    return unusable({ kind: "unsupported-keys" });
  }
  return { usable: true, key };
};

const sentence = (reason: Reason): string => {
  switch (reason.kind) {
    case "frozen":
      return "frozen: no payment goes through until a rotation lands";
    case "poisoned":
      return "poisoned: no payment goes through until a rotation lands";
    case "too-young":
      return `too young until ${new Date(reason.untilMilliseconds).toISOString().replace(".000", "")}: a payment may only rely on a checkpoint that has lived for the wallet's window`;
    case "awaiting-termination":
      return "awaiting termination: the identity is being closed and no payment goes through";
    case "no-checkpoint":
      return "no checkpoint: the identity holds none, so no payment goes through";
    case "unsupported-keys":
      return "unsupported keys: version 1 pays only for an identity with one current key and a threshold of one";
    case "unreadable":
      return "unreadable: the checkpoint datum is not of a layout this wallet reads";
  }
};

/** One line saying what the state allows, for a person. */
export const describeCheckpoint = (state: CheckpointState): string =>
  state.usable
    ? `usable (current key ${state.key.slice(0, 8)}…)`
    : state.reasons.map(sentence).join("; ");

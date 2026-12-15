import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import { blake2b } from "@noble/hashes/blake2b";
import type { Chain, ChainOutput } from "./chain/chain.js";
import { livePosition, type DataKeys, type Position } from "./checkpoint.js";
import { fromHex, hex, utf8 } from "./layouts/bytes.js";
import {
  constr,
  encodePlutusData,
  plutusDataFromDetailed,
  type PlutusData,
} from "./layouts/plutus-data.js";

type Node = any;

/**
 * How long a transaction can still be included once it is built, in slots (one second each). Short, because it is the time a person
 * must wait before it is safe to approve again after a reply was lost: a transaction cannot land after this bound.
 */
export const validityWindowSlots = 1200;

/** The domain tag the release writes at the head of the facts of an attestation, which names its token. */
const attestationDomain = "cardano-keri/freshness-attestation/v1";

const detailed = (datum: string): Node => {
  try {
    return JSON.parse(
      C.PlutusData.from_hex(datum).to_json(C.PlutusDatumSchema.DetailedSchema),
    );
  } catch {
    return undefined;
  }
};

/**
 * The instant, in milliseconds, an attestation states: the ninth field of the facts record that is the inline datum of the output
 * that holds its token. It reads nothing else: whether the attestation names the checkpoint's state, is minted and is young enough
 * is the script's to decide.
 */
export const attestedAt = (output: ChainOutput): number | undefined => {
  if (output.datum === undefined) return undefined;
  const json = detailed(output.datum);
  const at = json?.fields?.[8];
  return Number(json?.constructor) === 0 &&
    json.fields.length === 10 &&
    typeof at?.int !== "undefined"
    ? Number(at.int)
    : undefined;
};

// ------------------------------------------------------------------ the facts of an attestation, and the token that names them

/** Key digests with the threshold of the datum, as the release's facts record holds them. */
export type Keys = DataKeys;

/** The facts an attestation states, as the release's record holds them after its domain tag. */
export type Facts = {
  registry: string;
  aid: string;
  s: bigint;
  d: string;
  ee: bigint;
  k: Keys;
  n: Keys;
  attestedAt: bigint;
  count: bigint;
};

/** An output that carries an attestation of one registry and identifier, with the facts its datum states. */
export type Found = { output: ChainOutput; facts: Facts };

const keysData = (keys: Keys): PlutusData =>
  constr(0, keys.digests.map(fromHex), keys.threshold);

/** The name of the token of an attestation: the hash of the canonical serialisation of its facts record, as the release names it. */
export const attestationName = (facts: Facts): string =>
  hex(
    blake2b(
      encodePlutusData(
        constr(
          0,
          utf8(attestationDomain),
          fromHex(facts.registry),
          fromHex(facts.aid),
          facts.s,
          fromHex(facts.d),
          facts.ee,
          keysData(facts.k),
          keysData(facts.n),
          facts.attestedAt,
          facts.count,
        ),
      ),
      { dkLen: 32 },
    ),
  );

const isConstr = (n: Node, index: number, fields: number): boolean =>
  n !== undefined &&
  Number(n.constructor) === index &&
  Array.isArray(n.fields) &&
  n.fields.length === fields;
const int = (n: Node): bigint | undefined =>
  n?.int !== undefined ? BigInt(n.int) : undefined;
const bytes = (n: Node): string | undefined =>
  typeof n?.bytes === "string" ? n.bytes : undefined;

const keysOf = (n: Node): Keys | undefined => {
  if (!isConstr(n, 0, 2) || !Array.isArray(n.fields[0].list)) return undefined;
  const digests = n.fields[0].list.map(bytes);
  if (digests.some((d: string | undefined) => d === undefined))
    return undefined;
  return { digests, threshold: plutusDataFromDetailed(n.fields[1]) };
};

/** The facts a datum states: ten fields, the first the release's domain tag. Nothing is concluded from them here. */
const factsOf = (datum: string): Facts | undefined => {
  // a datum the facts reader cannot convert (a map where the release writes a threshold, say) is not an attestation, and never stops the search
  try {
    return readFacts(datum);
  } catch {
    return undefined;
  }
};

const readFacts = (datum: string): Facts | undefined => {
  const json = detailed(datum);
  if (!isConstr(json, 0, 10)) return undefined;
  const [domain, registry, aid, s, d, ee, k, n, at, count] = json.fields;
  const keys = keysOf(k);
  const next = keysOf(n);
  if (
    bytes(domain) !== hex(utf8(attestationDomain)) ||
    bytes(registry) === undefined ||
    bytes(aid) === undefined ||
    int(s) === undefined ||
    bytes(d) === undefined ||
    int(ee) === undefined ||
    keys === undefined ||
    next === undefined ||
    int(at) === undefined ||
    int(count) === undefined
  )
    return undefined;
  return {
    registry: bytes(registry)!,
    aid: bytes(aid)!,
    s: int(s)!,
    d: bytes(d)!,
    ee: int(ee)!,
    k: keys,
    n: next,
    attestedAt: int(at)!,
    count: int(count)!,
  };
};

/**
 * The attestations of the policy for one registry and one identifier that the script would read as such: the output carries the
 * facts as its inline datum, and holds the token named by the hash of those facts. Whether one names the checkpoint's state or is
 * young enough is judged afterwards; an output that lies about its facts, or states another registry or identifier, is not one.
 */
export const findAttestations = async (
  chain: Chain,
  policy: string,
  registry: string,
  aid: string,
): Promise<Found[]> => {
  const found: Found[] = [];
  for (const output of await chain.holdersOfPolicy(policy)) {
    if (output.datum === undefined) continue;
    const facts = factsOf(output.datum);
    if (
      facts === undefined ||
      facts.registry !== registry ||
      facts.aid !== aid ||
      !holds(output, policy, attestationName(facts))
    )
      continue;
    found.push({ output, facts });
  }
  return found;
};

const holds = (output: ChainOutput, policy: string, name: string): boolean =>
  output.assets.some(
    (a) => a.policy === policy && a.name === name && a.quantity > 0n,
  );

// ------------------------------------------------------------------ the judgement, in the release's names

/** What the judgement is made against: the policy and the registry the wallet fixes, and the datum of the authenticated checkpoint. */
export type Context = { policy: string; registry: string; checkpoint: string };

/** The release's names for what the wallet's requirement can say of an attestation. */
export const verdicts = [
  "accepted",
  "noAttestation",
  "notMinted",
  "notCheckpointState",
  "tooOld",
] as const;
export type Verdict = (typeof verdicts)[number];

const sameKeys = (a: Keys, b: Keys): boolean =>
  a.digests.length === b.digests.length &&
  a.digests.every((d, i) => d === b.digests[i]) &&
  hex(encodePlutusData(a.threshold)) === hex(encodePlutusData(b.threshold));

const namesState = (
  registry: string,
  facts: Facts,
  checkpoint: Position,
): boolean =>
  facts.registry === registry &&
  facts.aid === checkpoint.aid &&
  facts.ee === checkpoint.sn &&
  sameKeys(facts.k, checkpoint.k) &&
  sameKeys(facts.n, checkpoint.n);

/**
 * The release's `fresh`, for the wallet's requirement (no minimum number of witnesses, the establishment comparison) and a
 * maximum age in milliseconds: the clauses in the model's order, the first to fail the verdict. `upperMilliseconds` is the last
 * instant the transaction is valid at.
 */
export const judgeWithin = (
  found: Found | undefined,
  context: Context,
  maxAgeMilliseconds: number,
  upperMilliseconds: number,
): Verdict => {
  if (found === undefined) return "noAttestation";
  if (!holds(found.output, context.policy, attestationName(found.facts)))
    return "notMinted";
  const checkpoint = livePosition(context.checkpoint);
  if (
    checkpoint === undefined ||
    !namesState(context.registry, found.facts, checkpoint)
  )
    return "notCheckpointState";
  return BigInt(upperMilliseconds) >
    found.facts.attestedAt + BigInt(maxAgeMilliseconds)
    ? "tooOld"
    : "accepted";
};

const millisecondsPerMinute = 60_000;

/** The same, for the wallet's window in minutes. */
export const judgeAttestation = (
  found: Found | undefined,
  context: Context,
  windowMinutes: number,
  upperMilliseconds: number,
): Verdict =>
  judgeWithin(
    found,
    context,
    windowMinutes * millisecondsPerMinute,
    upperMilliseconds,
  );

// ------------------------------------------------------------------ choosing one for a transaction

/** Why no attestation lets a payment through: one reason of each kind there is. */
export type Reason =
  | { kind: "none" }
  | { kind: "another-state"; count: number }
  | { kind: "too-old"; ageMilliseconds: number };

export type Chosen = {
  kind: "chosen";
  found: Found;
  /** The last instant the transaction is valid at: the end of its validity or of the attestation's window, the earlier. */
  upperMilliseconds: number;
};
export type Refused = { kind: "refused"; reasons: Reason[] };

/**
 * The attestation a payment reads, among those found: the freshest that the script would accept for a transaction built now, judged at
 * the last instant of the shortest transaction there can be (valid for one slot from the tip), with the upper bound it will have. When none
 * is accepted, the reasons, one of each kind.
 */
export const chooseAttestation = (
  found: Found[],
  context: Context,
  windowMinutes: number,
  nowMilliseconds: number,
): Chosen | Refused => {
  const shortest = nowMilliseconds + 999;
  const accepted: Found[] = [];
  let another = 0;
  let youngestOld: Found | undefined;
  for (const f of found) {
    const verdict = judgeAttestation(f, context, windowMinutes, shortest);
    if (verdict === "accepted") accepted.push(f);
    else if (verdict === "notCheckpointState") another++;
    else if (
      verdict === "tooOld" &&
      (youngestOld === undefined ||
        f.facts.attestedAt > youngestOld.facts.attestedAt)
    )
      youngestOld = f;
  }
  const [freshest] = accepted.sort((a, b) =>
    a.facts.attestedAt === b.facts.attestedAt
      ? 0
      : a.facts.attestedAt > b.facts.attestedAt
        ? -1
        : 1,
  );
  if (freshest !== undefined)
    return {
      kind: "chosen",
      found: freshest,
      upperMilliseconds: Math.min(
        nowMilliseconds + validityWindowSlots * 1000 - 1,
        Number(freshest.facts.attestedAt) +
          windowMinutes * millisecondsPerMinute,
      ),
    };
  const reasons: Reason[] = [];
  if (found.length === 0) reasons.push({ kind: "none" });
  if (another > 0) reasons.push({ kind: "another-state", count: another });
  if (youngestOld !== undefined)
    reasons.push({
      kind: "too-old",
      ageMilliseconds: nowMilliseconds - Number(youngestOld.facts.attestedAt),
    });
  if (reasons.length === 0) reasons.push({ kind: "none" });
  return { kind: "refused", reasons };
};

const mint = "ckeri attestation mint";

/** What a person reads when no attestation lets the payment through: one line per reason, each saying what to do. */
export const refusalLines = (
  refused: Refused,
  windowMinutes: number,
): string[] =>
  refused.reasons.map((r) => {
    switch (r.kind) {
      case "none":
        return `no attestation of this identifier's checkpoint is on the chain: mint one with ${mint}`;
      case "another-state":
        return `${r.count === 1 ? "an attestation names" : `${r.count} attestations name`} another state of the checkpoint (the state before an advance): mint a new one with ${mint}`;
      case "too-old":
        return `the newest attestation of the checkpoint's state is ${Math.floor(r.ageMilliseconds / millisecondsPerMinute)} minutes old, and the window is ${windowMinutes} minutes: mint a fresh one with ${mint}`;
    }
  });

import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The verdict rows of the pinned release's freshness vectors, read out of the module that holds them (generated Aiken source of a
 * fixed layout): each row's inputs and the verdict the release's model recorded for them. Nothing here decides a verdict.
 */

type Value =
  | { kind: "bytes"; hex: string }
  | { kind: "int"; value: bigint }
  | { kind: "list"; items: Value[] }
  | { kind: "record"; name: string; fields: Map<string, Value> }
  | { kind: "call"; name: string; args: Value[] }
  | { kind: "name"; name: string };

const tokens = (text: string): string[] =>
  text.match(/#"[0-9a-f]*"|[A-Za-z_][A-Za-z0-9_]*|-?\d+|[{}()[\],:]/g) ?? [];

const parseValue = (ts: string[], at: { i: number }): Value => {
  const t = ts[at.i++]!;
  if (t.startsWith('#"')) return { kind: "bytes", hex: t.slice(2, -1) };
  if (/^-?\d+$/.test(t)) return { kind: "int", value: BigInt(t) };
  if (t === "[") {
    const items: Value[] = [];
    while (ts[at.i] !== "]") {
      items.push(parseValue(ts, at));
      if (ts[at.i] === ",") at.i++;
    }
    at.i++;
    return { kind: "list", items };
  }
  if (!/^[A-Za-z_]/.test(t)) throw new Error(`unexpected token ${t}`);
  if (ts[at.i] === "{") {
    at.i++;
    const fields = new Map<string, Value>();
    while (ts[at.i] !== "}") {
      const field = ts[at.i++]!;
      if (ts[at.i++] !== ":") throw new Error(`no colon after ${field}`);
      fields.set(field, parseValue(ts, at));
      if (ts[at.i] === ",") at.i++;
    }
    at.i++;
    return { kind: "record", name: t, fields };
  }
  if (ts[at.i] === "(") {
    at.i++;
    const args: Value[] = [];
    while (ts[at.i] !== ")") {
      args.push(parseValue(ts, at));
      if (ts[at.i] === ",") at.i++;
    }
    at.i++;
    return { kind: "call", name: t, args };
  }
  return { kind: "name", name: t };
};

const field = (v: Value, name: string): Value => {
  if (v.kind !== "record" || !v.fields.has(name))
    throw new Error(`no field ${name}`);
  return v.fields.get(name)!;
};
const int = (v: Value): number => {
  if (v.kind !== "int") throw new Error("not an integer");
  return Number(v.value);
};
const bytes = (v: Value): string => {
  if (v.kind !== "bytes") throw new Error("not bytes");
  return v.hex;
};
const optional = (v: Value): Value | undefined => {
  if (v.kind === "name" && v.name === "None") return undefined;
  if (v.kind === "call" && v.name === "Some") return v.args[0]!;
  throw new Error("not an option");
};
const list = (v: Value): Value[] => {
  if (v.kind !== "list") throw new Error("not a list");
  return v.items;
};
const keys = (v: Value): { digests: string[]; threshold: string } => {
  const threshold = field(v, "threshold");
  if (threshold.kind !== "call" || threshold.name !== "data")
    throw new Error("a threshold that is not data(#...)");
  return {
    digests: list(field(v, "digests")).map(bytes),
    threshold: bytes(threshold.args[0]!),
  };
};

export type Row = {
  name: string;
  /** The requirement the row was judged under; none when the row has none. */
  requirement?: { minCount: number; maxAge: number };
  comparison: "establishment" | "latestEvent";
  upper: number;
  presented?: {
    registry: string;
    aid: string;
    s: number;
    d: string;
    ee: number;
    k: { digests: string[]; threshold: string };
    n: { digests: string[]; threshold: string };
    attestedAt: number;
    count: number;
  };
  checkpoint: string;
  held: string[];
  /** The verdict the release's model recorded: `accepted`, or the refusal's name with a lower-case first letter. */
  expected: string;
};

const lowerFirst = (s: string): string => s[0]!.toLowerCase() + s.slice(1);

/** `Accepted` is `accepted`; `Refused(NoAttestation)` is `noAttestation`: the model's own names. */
const verdictName = (v: Value): string => {
  if (v.kind === "name") return lowerFirst(v.name);
  if (v.kind === "call" && v.name === "Refused" && v.args[0]?.kind === "name")
    return lowerFirst(v.args[0].name);
  throw new Error("a verdict of a shape the rows do not have");
};

export type Rows = {
  policy: string;
  registry: string;
  rows: Row[];
};

export const freshnessRows = (): Rows => {
  const release = process.env.SCKW_PINNED_RELEASE;
  if (!release)
    throw new Error("SCKW_PINNED_RELEASE must name the pinned release");
  const source = readFileSync(
    join(release, "onchain/lib/cardano_keri/freshness_vectors.ak"),
    "utf8",
  );
  const constant = (name: string): string => {
    const found = new RegExp(
      `pub const ${name}: ByteArray =\\s*#"([0-9a-f]+)"`,
    ).exec(source);
    if (!found) throw new Error(`the vectors module has no constant ${name}`);
    return found[1]!;
  };
  const rows: Row[] = [];
  const header = /pub fn row_(\w+)\(\) -> VerdictRow \{\s*VerdictRow \{/g;
  for (let m = header.exec(source); m; m = header.exec(source)) {
    const start = source.indexOf("VerdictRow {", m.index + m[0].length - 14);
    const ts = tokens(source.slice(start));
    const record = parseValue(ts, { i: 0 });
    const requirement = optional(field(record, "requirement"));
    const presented = optional(field(record, "presented"));
    const comparison = field(record, "comparison");
    const expected = field(record, "expected");
    rows.push({
      name: m[1]!,
      ...(requirement
        ? {
            requirement: {
              minCount: int(field(requirement, "min_count")),
              maxAge: int(field(requirement, "max_age")),
            },
          }
        : {}),
      comparison:
        comparison.kind === "name" && comparison.name === "Establishment"
          ? "establishment"
          : "latestEvent",
      upper: int(field(record, "upper")),
      ...(presented
        ? {
            presented: (() => {
              const a = field(presented, "attestation");
              return {
                registry: bytes(field(presented, "registry")),
                aid: bytes(field(presented, "aid")),
                s: int(field(a, "s")),
                d: bytes(field(a, "d")),
                ee: int(field(a, "ee")),
                k: keys(field(a, "k")),
                n: keys(field(a, "n")),
                attestedAt: int(field(a, "attested_at")),
                count: int(field(a, "count")),
              };
            })(),
          }
        : {}),
      checkpoint: bytes(field(record, "checkpoint")),
      held: list(field(record, "held")).map((h) => bytes(field(h, "name"))),
      expected: verdictName(expected),
    });
  }
  return { policy: constant("policy"), registry: constant("registry"), rows };
};

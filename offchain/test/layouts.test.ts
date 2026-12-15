import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  bech32Decode,
  bech32DecodeWords,
  bech32Encode,
  bech32EncodeWords,
  checksumBySymbols,
  prefixState,
  symbolTables,
} from "../src/layouts/bech32.js";
import { fromHex, hex, utf8 } from "../src/layouts/bytes.js";
import { decodeKey, decodeSignature, encodeKey } from "../src/layouts/cesr.js";
import { constr, encodePlutusData } from "../src/layouts/plutus-data.js";
import { redeemer } from "../src/layouts/redeemer.js";
import { domain, signedText } from "../src/layouts/signed-text.js";

const repositoryFile = (path: string): string =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

const pinnedRelease = (): string => {
  const root = process.env.SCKW_PINNED_RELEASE;
  assert.ok(
    root,
    "SCKW_PINNED_RELEASE must name the pinned cardano-keri release",
  );
  return root;
};

// ------------------------------------------------------------------ Plutus data

test("the preimages of the pinned release's identity vectors are written byte for byte", () => {
  const { vectors } = JSON.parse(
    readFileSync(
      `${pinnedRelease()}/lean/consumer-identity-vectors.json`,
      "utf8",
    ),
  ) as {
    vectors: {
      statePreimage: string;
      activePreimage: string;
      stateName: string;
      key: string;
      input: {
        statePolicy: string;
        seed: { transactionId: string; outputIndex: number };
        applicationPolicy: string;
      };
    }[];
  };
  assert.ok(
    vectors.length > 1,
    "the quantifier must range over several vectors",
  );
  for (const v of vectors) {
    const seed = constr(
      0,
      fromHex(v.input.seed.transactionId),
      BigInt(v.input.seed.outputIndex),
    );
    assert.equal(
      hex(
        encodePlutusData(constr(0, seed, fromHex(v.input.applicationPolicy))),
      ),
      v.statePreimage,
    );
    const registry = constr(
      0,
      fromHex(v.input.statePolicy),
      fromHex(v.stateName),
    );
    assert.equal(
      hex(encodePlutusData(constr(1, registry, fromHex(v.key)))),
      v.activePreimage,
    );
  }
});

test("empty constructors and lists are definite, non-empty ones indefinite", () => {
  assert.equal(hex(encodePlutusData(constr(1))), "d87a80");
  assert.equal(hex(encodePlutusData([])), "80");
  assert.equal(hex(encodePlutusData(constr(0, 1n))), "d8799f01ff");
  assert.equal(hex(encodePlutusData([1n, 2n])), "9f0102ff");
});

test("integers are written as the shortest CBOR integer, and big ones as bignums", () => {
  assert.equal(hex(encodePlutusData(0n)), "00");
  assert.equal(hex(encodePlutusData(23n)), "17");
  assert.equal(hex(encodePlutusData(24n)), "1818");
  assert.equal(hex(encodePlutusData(1000000n)), "1a000f4240");
  assert.equal(hex(encodePlutusData(-1n)), "20");
  assert.equal(hex(encodePlutusData(-25n)), "3818");
  assert.equal(hex(encodePlutusData(2n ** 64n)), "c249010000000000000000");
});

test("a byte string over 64 bytes is written as 64-byte chunks", () => {
  const long = new Uint8Array(65).fill(7);
  const expected = `5f5840${"07".repeat(64)}4107ff`;
  assert.equal(hex(encodePlutusData(long)), expected);
  const exact = new Uint8Array(64).fill(7);
  assert.equal(hex(encodePlutusData(exact)), `5840${"07".repeat(64)}`);
});

// ------------------------------------------------------------------ bech32

test("the published bech32 vectors decode and re-encode, and the broken ones are refused", () => {
  for (const valid of [
    "A12UEL5L",
    "a12uel5l",
    "split1checkupstagehandshakeupstreamerranterredcaperred2y9e3w",
    "?1ezyfcl",
  ]) {
    const { hrp, words } = bech32DecodeWords(valid);
    assert.equal(bech32EncodeWords({ hrp, words }), valid.toLowerCase());
  }
  for (const broken of [
    "pzry9x0s0muk",
    "1pzry9x0s0muk",
    "x1b4n0q5v",
    "li1dgmt3",
    "A1G7SGD8",
    "A12uEL5L",
    "10a06t8",
    "1qzzfhee",
  ]) {
    assert.throws(() => bech32DecodeWords(broken), Error, broken);
  }
});

test("a preprod script address is its header byte and its hash", () => {
  const text =
    "addr_test1wqr8p58yegmkn77qmksy9k888yhkfrqj98gk4qt2mwvk6gsf03ks7";
  const { hrp, bytes } = bech32Decode(text);
  assert.equal(hrp, "addr_test");
  assert.equal(bytes.length, 29);
  assert.equal(bytes[0], 0x70);
  assert.equal(bech32Encode(hrp, bytes), text);
  assert.throws(() => bech32Decode(text.slice(0, -1) + "8"));
});

// ------------------------------------------------------------------ CESR and the real signature

type Node = { bytes?: string; list?: Node[]; fields?: Node[]; int?: number };
type Fixture = { datum: Node };
const checkpoint = JSON.parse(
  repositoryFile("fixtures/preprod/checkpoint-43515e75-0.json"),
) as Fixture;
const signed = JSON.parse(
  repositoryFile("fixtures/preprod/signed-payload.json"),
) as {
  payload: string;
  signature: string;
};
const child = (node: Node | undefined, i: number): Node => {
  const found = node?.fields?.[i];
  assert.ok(found, `datum field ${i}`);
  return found;
};
const currentKeys = child(child(child(checkpoint.datum, 0), 8), 0).list;
const currentKeyBytes = currentKeys?.[0]?.bytes;
assert.ok(currentKeyBytes, "the live datum carries a current key");
const currentKeyText = Buffer.from(currentKeyBytes, "hex").toString("utf8");

const verifies = (
  key: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): boolean =>
  verify(
    null,
    message,
    createPublicKey({
      key: Buffer.concat([fromHex("302a300506032b6570032100"), key]),
      format: "der",
      type: "spki",
    }),
    signature,
  );

test("the live checkpoint's key text is a code D key of 32 bytes and the same bytes encode back to it", () => {
  assert.equal(currentKeyText.length, 44);
  assert.equal(currentKeyText[0], "D");
  const raw = decodeKey(currentKeyText);
  assert.equal(raw.length, 32);
  assert.equal(encodeKey(raw), currentKeyText);
});

test("the real signature of the identity verifies under the checkpoint's current key", () => {
  const signature = decodeSignature(signed.signature);
  assert.equal(signature.length, 64);
  assert.ok(
    verifies(decodeKey(currentKeyText), utf8(signed.payload), signature),
  );
  assert.ok(
    !verifies(decodeKey(currentKeyText), utf8(`${signed.payload} `), signature),
  );
});

test("a key or signature with a wrong code, a wrong length or a foreign character is refused", () => {
  assert.equal(decodeKey(currentKeyText).length, 32);
  assert.equal(decodeSignature(signed.signature).length, 64);
  assert.throws(() => decodeKey(`E${currentKeyText.slice(1)}`));
  assert.throws(() => decodeKey(currentKeyText.slice(0, 43)));
  assert.throws(() => decodeKey(`${currentKeyText}A`));
  assert.throws(() =>
    decodeKey(`${currentKeyText.slice(0, 20)}+${currentKeyText.slice(21)}`),
  );
  assert.throws(() => decodeSignature(`1B${signed.signature.slice(2)}`));
  assert.throws(() => decodeSignature(signed.signature.slice(0, 87)));
});

// ------------------------------------------------------------------ the signed text

const spent = { transactionId: "ab".repeat(32), index: 3 };
const testnetDestination =
  "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm";

test("the signed text is JSON in a fixed order without spaces, and names the change when there is one", () => {
  const expected = JSON.stringify({
    domain,
    spend: `${"ab".repeat(32)}#3`,
    payment: 1000000,
    to: testnetDestination,
    change: 2500000,
  });
  assert.equal(
    Buffer.from(
      signedText({
        spent,
        paymentAddress: testnetDestination,
        paymentLovelace: 1000000n,
        changeLovelace: 2500000n,
      }),
    ).toString("utf8"),
    expected,
  );
  assert.equal(domain, "simple-cardano-keri-wallet/unlock/1");
});

test("the signed text has no change field when nothing returns", () => {
  const expected = JSON.stringify({
    domain,
    spend: `${"ab".repeat(32)}#3`,
    payment: 7,
    to: testnetDestination,
  });
  assert.equal(
    Buffer.from(
      signedText({
        spent,
        paymentAddress: testnetDestination,
        paymentLovelace: 7n,
      }),
    ).toString("utf8"),
    expected,
  );
});

test("the signed text refuses what no transaction can carry", () => {
  const ok = { spent, paymentAddress: testnetDestination, paymentLovelace: 1n };
  assert.ok(signedText({ ...ok, changeLovelace: 1n }).length > 0);
  assert.throws(() => signedText({ ...ok, paymentLovelace: 0n }));
  assert.throws(() => signedText({ ...ok, paymentLovelace: -1n }));
  assert.throws(() => signedText({ ...ok, changeLovelace: 0n }));
  assert.throws(() => signedText({ ...ok, changeLovelace: -5n }));
  assert.throws(() => signedText({ ...ok, spent: { ...spent, index: -1 } }));
  assert.throws(() =>
    signedText({ ...ok, spent: { ...spent, transactionId: "AB".repeat(32) } }),
  );
  assert.throws(() =>
    signedText({ ...ok, spent: { ...spent, transactionId: "ab".repeat(31) } }),
  );
  assert.throws(() =>
    signedText({ ...ok, paymentAddress: `${testnetDestination}x` }),
  );
});

test("the signed text of a large payment has no exponent and no leading zero", () => {
  const text = Buffer.from(
    signedText({
      spent: { ...spent, index: 0 },
      paymentAddress: testnetDestination,
      paymentLovelace: 45000000000000000n,
    }),
  ).toString("utf8");
  assert.match(text, /"payment":45000000000000000,/);
  assert.match(text, /#0"/);
});

// ------------------------------------------------------------------ the redeemer

test("a merge is constructor 1 without fields", () => {
  assert.equal(hex(encodePlutusData(redeemer({ kind: "merge" }))), "d87a80");
});

test("a signed spend carries the signature and the output positions, the change position optional", () => {
  const signature = new Uint8Array(64).fill(0xaa);
  const withoutChange = redeemer({
    kind: "signed",
    signature,
    paymentIndex: 2,
  });
  assert.equal(
    hex(encodePlutusData(withoutChange)),
    `d8799f5840${"aa".repeat(64)}02d87a80ff`,
  );
  const withChange = redeemer({
    kind: "signed",
    signature,
    paymentIndex: 2,
    changeIndex: 5,
  });
  assert.equal(
    hex(encodePlutusData(withChange)),
    `d8799f5840${"aa".repeat(64)}02d8799f05ffff`,
  );
  assert.throws(() =>
    redeemer({
      kind: "signed",
      signature: signature.slice(1),
      paymentIndex: 0,
    }),
  );
  assert.throws(() =>
    redeemer({ kind: "signed", signature, paymentIndex: -1 }),
  );
});

// ------------------------------------------------------------------ the on-chain checksum

test("the checksum computed by symbols and tables is the bech32 checksum", () => {
  let seed = 12345;
  const next = (n: number): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  for (let round = 0; round < 300; round++) {
    const hrp = round % 2 === 0 ? "addr" : "addr_test";
    const words = Array.from({ length: 1 + next(100) }, () => next(32));
    const expected = bech32EncodeWords({ hrp, words }).slice(-6);
    const charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
    assert.equal(
      checksumBySymbols(hrp, words)
        .map((w) => charset[w])
        .join(""),
      expected,
    );
  }
});

test("the checksum state after a prefix, then the words, is the checksum of the words under that prefix", () => {
  const words = [1, 2, 3, 30, 31, 0, 7];
  for (const hrp of ["addr", "addr_test"]) {
    const [a, b, c, d, e, f] = prefixState(hrp) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    assert.equal(
      a < 32 && b < 32 && c < 32 && d < 32 && e < 32 && f < 32,
      true,
    );
    assert.deepEqual(prefixState(hrp), prefixState(hrp));
    assert.notDeepEqual(prefixState("addr"), prefixState("addr_test"));
    const direct = checksumBySymbols(hrp, words);
    const resumed = [...words, 0, 0, 0, 0, 0, 0].reduce((state, w) => {
      const { xor, generator } = symbolTables();
      const [top, s1, s2, s3, s4, s5] = state as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const row = (s: number): number => generator[top * 6 + s]!;
      return [
        xor[s1 * 32 + row(0)]!,
        xor[s2 * 32 + row(1)]!,
        xor[s3 * 32 + row(2)]!,
        xor[s4 * 32 + row(3)]!,
        xor[s5 * 32 + row(4)]!,
        xor[w * 32 + row(5)]!,
      ];
    }, prefixState(hrp));
    assert.deepEqual([...resumed.slice(0, 5), resumed[5]! ^ 1], direct);
  }
});

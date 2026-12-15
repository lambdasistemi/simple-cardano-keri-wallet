import { blake2b } from "@noble/hashes/blake2b";
import { bech32Encode } from "./bech32.js";
import { concat, fromHex, hex, utf8 } from "./bytes.js";
import { constr, encodePlutusData, type PlutusData } from "./plutus-data.js";
import { applyData } from "./uplc.js";

export type WalletParameters = {
  network: 0 | 1;
  statePolicy: string;
  seed: { transactionId: string; index: number };
  identifier: string;
  checkpointCredential: string;
  windowMilliseconds: number;
  applicationPolicy: string;
  attestationPolicy: string;
  attestationWindowMinutes: number;
};

export type StakePart = { kind: "key" | "script"; hash: string };

const hash28 = (text: string, what: string): Uint8Array => {
  if (!/^[0-9a-f]{56}$/.test(text))
    throw new Error(`${what}: 28 bytes in lowercase hexadecimal`);
  return fromHex(text);
};

/** The one argument the script is applied to: constructor 0 with the nine parameters, in this order. */
export const parametersData = (p: WalletParameters): PlutusData => {
  if (p.network !== 0 && p.network !== 1) throw new Error("network is 0 or 1");
  if (!/^[0-9a-f]{64}$/.test(p.seed.transactionId))
    throw new Error("seed transaction id: 32 bytes in hexadecimal");
  if (!Number.isSafeInteger(p.seed.index) || p.seed.index < 0)
    throw new Error("seed output index");
  if (!/^[\x21-\x7e]+$/.test(p.identifier))
    throw new Error("identifier: non-empty printable ASCII");
  if (!Number.isSafeInteger(p.windowMilliseconds) || p.windowMilliseconds < 0)
    throw new Error("window");
  if (
    !Number.isSafeInteger(p.attestationWindowMinutes) ||
    p.attestationWindowMinutes < 1
  )
    throw new Error(
      "attestation window: a whole number of minutes, one or more",
    );
  return constr(
    0,
    BigInt(p.network),
    hash28(p.statePolicy, "state policy"),
    constr(0, fromHex(p.seed.transactionId), BigInt(p.seed.index)),
    utf8(p.identifier),
    hash28(p.checkpointCredential, "checkpoint credential"),
    BigInt(p.windowMilliseconds),
    hash28(p.applicationPolicy, "application policy"),
    hash28(p.attestationPolicy, "attestation policy"),
    BigInt(p.attestationWindowMinutes),
  );
};

/** The script hash and the address of the wallet the parameters fix, from the blueprint's compiled code. */
export const walletAddress = (
  compiledCode: string,
  parameters: WalletParameters,
  stake?: StakePart,
): { scriptHash: string; address: string } => {
  const applied = applyData(
    fromHex(compiledCode),
    encodePlutusData(parametersData(parameters)),
  );
  const scriptHash = hex(
    blake2b(concat(Uint8Array.of(3), applied), { dkLen: 28 }),
  );
  const header =
    (stake === undefined ? 0x70 : stake.kind === "key" ? 0x10 : 0x30) |
    parameters.network;
  const bytes = concat(
    Uint8Array.of(header),
    fromHex(scriptHash),
    stake === undefined ? new Uint8Array(0) : hash28(stake.hash, "stake part"),
  );
  return {
    scriptHash,
    address: bech32Encode(
      parameters.network === 0 ? "addr_test" : "addr",
      bytes,
    ),
  };
};

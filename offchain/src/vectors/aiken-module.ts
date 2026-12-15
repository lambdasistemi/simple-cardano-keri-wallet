import { bech32Decode } from "../layouts/bech32.js";
import { fromHex, hex } from "../layouts/bytes.js";
import { decodeKey, decodeSignature } from "../layouts/cesr.js";
import {
  constr,
  encodePlutusData,
  type PlutusData,
} from "../layouts/plutus-data.js";

// The Aiken tests read the published vectors, and the recorded preprod fixtures, through one module this
// converter writes: no vector is typed into Aiken source, and none of it is kept in the repository.

type Json = { [key: string]: Json } | Json[] | string | number | boolean | null;

const field = (value: Json | undefined, name: string): Json => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !(name in value)
  ) {
    throw new Error(`missing field ${name}`);
  }
  return value[name]!;
};
const text = (value: Json | undefined, name: string): string => {
  const found = field(value, name);
  if (typeof found !== "string") throw new Error(`${name} is not a string`);
  return found;
};
const number = (value: Json | undefined, name: string): number => {
  const found = field(value, name);
  if (typeof found !== "number") throw new Error(`${name} is not a number`);
  return found;
};
const list = (value: Json | undefined, name: string): Json[] => {
  const found = field(value, name);
  if (!Array.isArray(found)) throw new Error(`${name} is not a list`);
  return found;
};

const bytes = (hexText: string): string => `#"${hexText}"`;
const label = (id: string): string => JSON.stringify(id);
const option = (value: string | null): string =>
  value === null ? "None" : `Some(${value})`;

const credential = (kind: "key" | "script", hash: string): string =>
  kind === "script"
    ? `Script(${bytes(hash)})`
    : `VerificationKey(${bytes(hash)})`;

/** The Aiken address of the bytes of a Shelley base or enterprise address. */
const address = (addressBytes: Uint8Array): string => {
  const type = addressBytes[0]! >>> 4;
  const kinds: Record<number, ["key" | "script", ("key" | "script")?]> = {
    0: ["key", "key"],
    1: ["script", "key"],
    2: ["key", "script"],
    3: ["script", "script"],
    6: ["key"],
    7: ["script"],
  };
  const kind = kinds[type];
  if (kind === undefined)
    throw new Error(`address type ${type} is not a base or enterprise address`);
  const payment = hex(addressBytes.slice(1, 29));
  const stake =
    kind[1] === undefined
      ? "None"
      : `Some(Inline(${credential(kind[1], hex(addressBytes.slice(29, 57)))}))`;
  return `Address { payment_credential: ${credential(kind[0], payment)}, stake_credential: ${stake} }`;
};

const outputReference = (value: Json | undefined): string =>
  `OutputReference { transaction_id: ${bytes(text(value, "transactionId"))}, output_index: ${number(value, "index")} }`;

const parameters = (value: Json | undefined): string => {
  const seed = field(value, "seed");
  return `Parameters { network: ${number(value, "network")}, state_policy: ${bytes(text(value, "statePolicy"))}, seed: ${outputReference(seed)}, identifier: ${JSON.stringify(text(value, "identifier"))}, checkpoint_credential: ${bytes(text(value, "checkpointCredential"))}, window: ${number(value, "windowMilliseconds")}, application_policy: ${bytes(text(value, "applicationPolicy"))}, attestation_policy: ${bytes(text(value, "attestationPolicy"))}, attestation_window: ${number(value, "attestationWindowMinutes")} }`;
};

const textVector = (v: Json): string => {
  const payment = field(v, "payment");
  const change = field(v, "change");
  return `TextVector {
      id: ${label(text(v, "id"))},
      network: ${number(v, "network")},
      spent: ${outputReference(field(v, "spent"))},
      payment_address: ${address(fromHex(text(payment, "addressBytes")))},
      payment_bytes: ${bytes(text(payment, "addressBytes"))},
      payment_text: ${JSON.stringify(text(payment, "address"))},
      payment_lovelace: ${text(payment, "lovelace")},
      change: ${option(typeof change === "string" ? change : null)},
      text: ${bytes(text(v, "textHex"))},
      signature: ${bytes(text(v, "signature"))},
      altered_text: ${bytes(text(v, "alteredTextHex"))},
      altered_signature: ${bytes(text(v, "signatureOfAlteredText"))},
      other_signature: ${bytes(text(v, "signatureByOtherKey"))},
    }`;
};

const refusedDestination = (r: Json): string => {
  const bytesOf = fromHex(text(r, "addressBytes"));
  const pointer = field(r, "pointer");
  const kind = bytesOf[0]! >>> 4 === 5 ? "Script" : "VerificationKey";
  return `RefusedDestination {
      id: ${label(text(r, "id"))},
      network: ${number(r, "network")},
      address: Address {
        payment_credential: ${kind}(${bytes(hex(bytesOf.slice(1, 29)))}),
        stake_credential: Some(
          Pointer { slot_number: ${number(pointer, "slot")}, transaction_index: ${number(pointer, "transactionIndex")}, certificate_index: ${number(pointer, "certificateIndex")} },
        ),
      },
    }`;
};

const redeemerVector = (v: Json): string => {
  const kind = text(v, "kind");
  const value =
    kind === "merge"
      ? "Merge"
      : `Signed { signature: ${bytes(text(v, "signature"))}, payment_index: ${number(v, "paymentIndex")}, change_index: ${option(Object.hasOwn(v as object, "changeIndex") ? String(number(v, "changeIndex")) : null)} }`;
  return `RedeemerVector { id: ${label(text(v, "id"))}, cbor: ${bytes(text(v, "cbor"))}, redeemer: ${value} }`;
};

const addressVector = (v: Json): string =>
  `AddressVector { id: ${label(text(v, "id"))}, parameters: ${parameters(field(v, "parameters"))}, parameters_cbor: ${bytes(text(v, "parametersCbor"))} }`;

/** Plutus data of the JSON a chain index writes for an inline datum. */
const koiosData = (node: Json): PlutusData => {
  if (typeof node !== "object" || node === null || Array.isArray(node))
    throw new Error("datum node");
  if (Object.hasOwn(node, "constructor"))
    return constr(
      Number(node.constructor),
      ...list(node, "fields").map(koiosData),
    );
  if (Object.hasOwn(node, "int")) return BigInt(node.int as number);
  if (Object.hasOwn(node, "bytes")) return fromHex(node.bytes as string);
  if (Object.hasOwn(node, "list")) return list(node, "list").map(koiosData);
  throw new Error("datum node kind");
};

const liveCheckpoint = (checkpoint: Json, signed: Json, seed: Json): string => {
  const addressBytes = bech32Decode(text(checkpoint, "address")).bytes;
  const assets = list(checkpoint, "assets");
  const asset = assets[0]!;
  const datumCbor = hex(
    encodePlutusData(koiosData(field(checkpoint, "datum"))),
  );
  const record = koiosData(field(checkpoint, "datum")) as {
    fields: PlutusData[];
  };
  const live = (record.fields[0] as { fields: PlutusData[] }).fields;
  const keyMaterial = live[8] as { fields: PlutusData[] };
  const currentKeys = keyMaterial.fields[0] as Uint8Array[];
  const keyText = Buffer.from(currentKeys[0]!).toString("utf8");
  const identifier = Buffer.from(live[0] as Uint8Array).toString("utf8");
  if (identifier !== text(field(signed, "identifier"), "id"))
    throw new Error("the signature is not of the checkpoint's identifier");
  return `LiveCheckpoint {
      parameters: ${parameters(seed)},
      output: Output {
        address: ${address(addressBytes)},
        value: assets.from_lovelace(${text(checkpoint, "value")})
          |> assets.add(${bytes(text(asset, "policy_id"))}, ${bytes(text(asset, "asset_name"))}, ${text(asset, "quantity")}),
        datum: InlineDatum(datum),
        reference_script: None,
      },
      born_at: ${Number(live[5] as bigint)},
      current_key: ${bytes(hex(decodeKey(keyText)))},
      payload: ${bytes(hex(new TextEncoder().encode(text(signed, "payload"))))},
      signature: ${bytes(hex(decodeSignature(text(signed, "signature"))))},
      datum_cbor: ${bytes(datumCbor)},
    }`;
};

export type AikenInputs = {
  signedText: Json;
  redeemer: Json;
  walletAddress: Json;
  /** The checkpoint of the earlier registry, with the real signature of its identity, and that registry's parameters. */
  checkpoint: Json;
  signedPayload: Json;
  earlierParameters: Json;
  /** The checkpoint recorded from the registry the wallet fixtures belong to, and the parameters of that wallet. */
  recordedCheckpoint: Json;
  preprodParameters: Json;
};

const recordedCheckpoint = (checkpoint: Json, seed: Json): string => {
  const asset = list(checkpoint, "assets")[0]!;
  const record = koiosData(field(checkpoint, "datum")) as {
    fields: PlutusData[];
  };
  const live = (record.fields[0] as { fields: PlutusData[] }).fields;
  const keyMaterial = live[8] as { fields: PlutusData[] };
  const keyText = Buffer.from(
    (keyMaterial.fields[0] as Uint8Array[])[0]!,
  ).toString("utf8");
  const identifier = Buffer.from(live[0] as Uint8Array).toString("utf8");
  if (identifier !== text(seed, "identifier"))
    throw new Error(
      "the recorded checkpoint is not of the wallet's identifier",
    );
  return `RecordedCheckpoint {
      parameters: ${parameters(seed)},
      output: Output {
        address: ${address(bech32Decode(text(checkpoint, "address")).bytes)},
        value: assets.from_lovelace(${text(checkpoint, "value")})
          |> assets.add(${bytes(text(asset, "policy_id"))}, ${bytes(text(asset, "asset_name"))}, ${text(asset, "quantity")}),
        datum: InlineDatum(datum),
        reference_script: None,
      },
      born_at: ${Number(live[5] as bigint)},
      current_key: ${bytes(hex(decodeKey(keyText)))},
    }`;
};

export const aikenModule = (i: AikenInputs): string => {
  const datumCbor = hex(
    encodePlutusData(koiosData(field(i.checkpoint, "datum"))),
  );
  const recordedDatumCbor = hex(
    encodePlutusData(koiosData(field(i.recordedCheckpoint, "datum"))),
  );
  return `//// GENERATED by the vector generator from docs/vectors and fixtures/preprod. DO NOT EDIT.
//// The published vectors and the recorded preprod fixtures, as values for the tests.

use aiken/cbor
use cardano/address.{Address, Inline, Pointer, Script, VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, Output, OutputReference}
use sckw/parameters.{Parameters}
use sckw/redeemer.{Merge, Signed}
use sckw/vector_types.{
  AddressVector, LiveCheckpoint, RecordedCheckpoint, RedeemerVector,
  RefusedDestination, TextVector,
}

pub fn signer() -> ByteArray {
  ${bytes(text(field(i.signedText, "signer"), "publicKey"))}
}

pub fn signer_text() -> ByteArray {
  ${JSON.stringify(text(field(i.signedText, "signer"), "cesr"))}
}

pub fn other_signer_text() -> ByteArray {
  ${JSON.stringify(text(field(i.signedText, "otherSigner"), "cesr"))}
}

pub fn other_signer() -> ByteArray {
  ${bytes(text(field(i.signedText, "otherSigner"), "publicKey"))}
}

pub fn text_vectors() -> List<TextVector> {
  [
    ${list(i.signedText, "vectors").map(textVector).join(",\n    ")},
  ]
}

pub fn refused_destinations() -> List<RefusedDestination> {
  [
    ${list(i.signedText, "refusedDestinations").map(refusedDestination).join(",\n    ")},
  ]
}

pub fn redeemer_vectors() -> List<RedeemerVector> {
  [
    ${list(i.redeemer, "vectors").map(redeemerVector).join(",\n    ")},
  ]
}

pub fn address_vectors() -> List<AddressVector> {
  [
    ${list(i.walletAddress, "vectors").map(addressVector).join(",\n    ")},
  ]
}

pub fn live_checkpoint() -> LiveCheckpoint {
  expect Some(datum) = cbor.deserialise(${bytes(datumCbor)})
  ${liveCheckpoint(i.checkpoint, i.signedPayload, i.earlierParameters)}
}

pub fn recorded_checkpoint() -> RecordedCheckpoint {
  expect Some(datum) = cbor.deserialise(${bytes(recordedDatumCbor)})
  ${recordedCheckpoint(i.recordedCheckpoint, i.preprodParameters)}
}
`;
};

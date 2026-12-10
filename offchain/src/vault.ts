import { blake2b } from "@noble/hashes/blake2b";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createPrivateKey,
  createPublicKey,
  hkdfSync,
  scryptSync,
  sign,
  timingSafeEqual,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { bech32Encode } from "./layouts/bech32.js";
import { concat, fromHex, hex } from "./layouts/bytes.js";
import { Refusal } from "./refusal.js";

/** An opened Singular vault: the payment key of the account that pays fees, never exposed as bytes. */
export type Vault = {
  /** The blake2b-224 hash of the verification key, in hexadecimal. */
  keyHash: string;
  /** The enterprise address of the key on a network: 0 for a test network, 1 for mainnet. */
  address(network: 0 | 1): string;
  /** A verification key and the Ed25519 signature of a transaction body hash by the key. */
  witness(bodyHash: Uint8Array): {
    publicKey: Uint8Array;
    signature: Uint8Array;
  };
};

const base64 = (text: string): Buffer => Buffer.from(text, "base64");

/** The plaintext of an age file with one scrypt passphrase recipient, or `undefined` when anything about it fails. */
const ageDecrypt = (file: Buffer, passphrase: string): Buffer | undefined => {
  try {
    const marker = Buffer.from("\n--- ");
    const at = file.indexOf(marker);
    if (at < 0) return undefined;
    const macEnd = file.indexOf(0x0a, at + 1 + 4);
    const headerBytes = file.subarray(0, at + 4);
    const mac = base64(
      file.subarray(at + marker.length, macEnd).toString("latin1"),
    );
    const lines = file.subarray(0, at).toString("latin1").split("\n");
    if (lines[0] !== "age-encryption.org/v1") return undefined;
    const stanza = lines[1]?.split(" ");
    if (stanza?.length !== 4 || stanza[0] !== "->" || stanza[1] !== "scrypt")
      return undefined;
    const salt = base64(stanza[2]!);
    const logN = Number(stanza[3]);
    if (salt.length !== 16 || !Number.isInteger(logN) || logN < 1 || logN > 22)
      return undefined;
    const wrapped = base64(lines.slice(2).join(""));
    if (wrapped.length !== 32) return undefined;

    const wrapKey = scryptSync(
      passphrase,
      Buffer.concat([Buffer.from("age-encryption.org/v1/scrypt"), salt]),
      32,
      { N: 2 ** logN, r: 8, p: 1, maxmem: 2 ** logN * 128 * 8 * 2 },
    );
    const open = (
      key: Uint8Array,
      nonce: Uint8Array,
      sealed: Buffer,
    ): Buffer => {
      const decipher = createDecipheriv("chacha20-poly1305", key, nonce, {
        authTagLength: 16,
      });
      decipher.setAuthTag(sealed.subarray(sealed.length - 16));
      return Buffer.concat([
        decipher.update(sealed.subarray(0, sealed.length - 16)),
        decipher.final(),
      ]);
    };
    const fileKey = open(wrapKey, new Uint8Array(12), wrapped);

    const macKey = Buffer.from(
      hkdfSync("sha256", fileKey, new Uint8Array(0), "header", 32),
    );
    const expected = createHmac("sha256", macKey).update(headerBytes).digest();
    if (mac.length !== 32 || !timingSafeEqual(mac, expected)) return undefined;

    const payload = file.subarray(macEnd + 1);
    const streamKey = Buffer.from(
      hkdfSync("sha256", fileKey, payload.subarray(0, 16), "payload", 32),
    );
    const chunk = 64 * 1024 + 16;
    const body = payload.subarray(16);
    const plain: Buffer[] = [];
    for (
      let at = 0, counter = 0;
      at < body.length || counter === 0;
      at += chunk, counter++
    ) {
      const last = at + chunk >= body.length;
      const nonce = Buffer.alloc(12);
      nonce.writeUIntBE(counter, 5, 6);
      nonce[11] = last ? 1 : 0;
      plain.push(
        open(
          streamKey,
          nonce,
          body.subarray(at, Math.min(at + chunk, body.length)),
        ),
      );
      if (last) break;
    }
    return Buffer.concat(plain);
  } catch {
    return undefined;
  }
};

/** Open a vault file with its passphrase. A wrong passphrase, a corrupt file and a file that is not a vault give one refusal. */
export const openVault = (file: string, passphrase: string): Vault => {
  let bytes: Buffer;
  try {
    bytes = readFileSync(file);
  } catch {
    throw new Refusal(`the vault ${file} cannot be read`);
  }
  const refusal = new Refusal(
    `the vault ${file} could not be opened with that passphrase`,
  );
  const plain = passphrase === "" ? undefined : ageDecrypt(bytes, passphrase);
  if (!plain) throw refusal;
  let seed: Uint8Array;
  try {
    const envelope = JSON.parse(plain.toString("utf8")) as {
      type?: string;
      cborHex?: string;
    };
    if (
      envelope.type !== "PaymentSigningKeyShelley_ed25519" ||
      !/^5820[0-9a-f]{64}$/.test(envelope.cborHex ?? "")
    )
      throw new Refusal(
        `the vault ${file} holds a key of a kind sckw does not use: it needs a payment signing key`,
      );
    seed = fromHex(envelope.cborHex!.slice(4));
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw refusal;
  }
  const key = createPrivateKey({
    key: Buffer.from(concat(fromHex("302e020100300506032b657004220420"), seed)),
    format: "der",
    type: "pkcs8",
  });
  const publicKey = new Uint8Array(
    createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32),
  );
  const keyHash = hex(blake2b(publicKey, { dkLen: 28 }));
  return {
    keyHash,
    address: (network) =>
      bech32Encode(
        network === 0 ? "addr_test" : "addr",
        concat(Uint8Array.of(0x60 | network), fromHex(keyHash)),
      ),
    witness: (bodyHash) => ({
      publicKey,
      signature: new Uint8Array(sign(null, bodyHash, key)),
    }),
  };
};

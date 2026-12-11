export const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const decodeBase64Url = (text: string): Uint8Array => {
  if (text.length % 4 !== 0)
    throw new Error("length is not a multiple of four");
  const out = new Uint8Array((text.length / 4) * 3);
  for (let at = 0; at < text.length; at += 4) {
    let group = 0;
    for (const c of text.slice(at, at + 4)) {
      const sextet = alphabet.indexOf(c);
      if (sextet < 0) throw new Error(`not a base64url character: ${c}`);
      group = (group << 6) | sextet;
    }
    out.set(
      [(group >>> 16) & 255, (group >>> 8) & 255, group & 255],
      (at / 4) * 3,
    );
  }
  return out;
};

const encodeBase64Url = (bytes: Uint8Array): string => {
  let out = "";
  for (let at = 0; at < bytes.length; at += 3) {
    const group = (bytes[at]! << 16) | (bytes[at + 1]! << 8) | bytes[at + 2]!;
    for (const shift of [18, 12, 6, 0]) out += alphabet[(group >>> shift) & 63];
  }
  return out;
};

/** Raw bytes behind a CESR text: the code, then the base64url of the zero lead bytes and the raw bytes. */
const decodeQualified = (
  text: string,
  code: string,
  length: number,
  rawLength: number,
): Uint8Array => {
  if (text.length !== length || !text.startsWith(code))
    throw new Error(`not a ${code} text of ${length} characters`);
  const lead = decodeBase64Url(
    "A".repeat(code.length) + text.slice(code.length),
  );
  const padding = lead.length - rawLength;
  if (lead.slice(0, padding).some((b) => b !== 0))
    throw new Error("non-zero padding bits");
  return lead.slice(padding);
};

/** The 32 raw bytes of a qualified CESR Ed25519 public key (code `D`, 44 characters). */
export const decodeKey = (text: string): Uint8Array =>
  decodeQualified(text, "D", 44, 32);

/** The 64 raw bytes of a qualified CESR Ed25519 signature (code `0B`, 88 characters). */
export const decodeSignature = (text: string): Uint8Array =>
  decodeQualified(text, "0B", 88, 64);

/** The qualified CESR text of 32 raw key bytes. */
export const encodeKey = (raw: Uint8Array): string => {
  if (raw.length !== 32) throw new Error("an Ed25519 key has 32 bytes");
  return `D${encodeBase64Url(Uint8Array.of(0, ...raw)).slice(1)}`;
};

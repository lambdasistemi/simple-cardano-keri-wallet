export type Words = { hrp: string; words: number[] };

const charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

const polymod = (values: number[]): number => {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    generators.forEach((g, i) => {
      if ((top >>> i) & 1) chk ^= g;
    });
  }
  return chk >>> 0;
};

const expand = (hrp: string): number[] => [
  ...[...hrp].map((c) => c.charCodeAt(0) >>> 5),
  0,
  ...[...hrp].map((c) => c.charCodeAt(0) & 31),
];

const checksum = (hrp: string, words: number[]): number[] => {
  const mod = polymod([...expand(hrp), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  return [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
};

export const bech32DecodeWords = (text: string): Words => {
  if (text !== text.toLowerCase() && text !== text.toUpperCase())
    throw new Error("mixed case");
  const lower = text.toLowerCase();
  const separator = lower.lastIndexOf("1");
  if (separator < 1 || lower.length - separator - 1 < 6)
    throw new Error("no human readable part or checksum");
  const hrp = lower.slice(0, separator);
  for (const c of hrp) {
    const code = c.charCodeAt(0);
    if (code < 33 || code > 126)
      throw new Error("human readable part character");
  }
  const words = [...lower.slice(separator + 1)].map((c) => {
    const w = charset.indexOf(c);
    if (w < 0) throw new Error(`not a bech32 character: ${c}`);
    return w;
  });
  if (polymod([...expand(hrp), ...words]) !== 1) throw new Error("checksum");
  return { hrp, words: words.slice(0, -6) };
};

export const bech32EncodeWords = ({ hrp, words }: Words): string => {
  if (hrp !== hrp.toLowerCase() || hrp.length === 0)
    throw new Error("human readable part");
  return `${hrp}1${[...words, ...checksum(hrp, words)].map((w) => charset[w]).join("")}`;
};

const regroup = (
  values: number[],
  from: number,
  to: number,
  pad: boolean,
): number[] => {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const mask = (1 << to) - 1;
  for (const v of values) {
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >>> bits) & mask);
    }
    acc &= (1 << bits) - 1;
  }
  if (pad) {
    if (bits > 0) out.push((acc << (to - bits)) & mask);
  } else if (bits >= from || acc !== 0) {
    throw new Error("padding");
  }
  return out;
};

/** A Cardano address text: the bytes behind the five-bit words. */
export const bech32Decode = (
  text: string,
): { hrp: string; bytes: Uint8Array } => {
  const { hrp, words } = bech32DecodeWords(text);
  return { hrp, bytes: Uint8Array.from(regroup(words, 5, 8, false)) };
};

export const bech32Encode = (hrp: string, bytes: Uint8Array): string =>
  bech32EncodeWords({ hrp, words: regroup([...bytes], 8, 5, true) });

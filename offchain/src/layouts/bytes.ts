export const hex = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("hex");

export const fromHex = (text: string): Uint8Array => {
  if (!/^([0-9a-f]{2})*$/.test(text))
    throw new Error(`not lowercase hexadecimal: ${text}`);
  return new Uint8Array(Buffer.from(text, "hex"));
};

export const utf8 = (text: string): Uint8Array =>
  new TextEncoder().encode(text);

export const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const fixtureUrl = (name: string): URL =>
  new URL(`../../../../fixtures/oobi/${name}`, import.meta.url);

/** A recorded file, as the bytes it holds. */
export const recorded = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(fixtureUrl(name)));

export const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** The hash of every recorded file, as the folder's own list gives them. */
export const recordedHashes = (): Map<string, string> =>
  new Map(
    readFileSync(fixtureUrl("SHA256SUMS"), "utf8")
      .split("\n")
      .filter((l) => l !== "")
      .map((l) => {
        const [hash, name] = l.split(/\s+/);
        return [name!, hash!];
      }),
  );

export const identifiers = {
  agent: "EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y",
  group: "EBE1qufNz9jSMWfxwOBcA8i9VIbEsaZp6kSybwEEpedU",
  /** The client controller and the delegated agent that KERIA's answer carries beside the identifier. */
  controller: "EGYbOwRJUmGhgkRgnAbGBQxRh7LSYAfUEGLkkMnYUU9g",
  delegatedAgent: "EHKZ2H8mezWqQY8blGXzVfOTCZk-7HjhbhR89iT-bT21",
};

/** Each recorded answer, the identifier it names, and the file ckeri accepted from it. */
export const cases = [
  {
    answer: "agent-oobi.cesr",
    identifier: identifiers.agent,
    accepted: `${identifiers.agent}-kel.cesr`,
  },
  {
    answer: "wit-5642.cesr",
    identifier: identifiers.agent,
    accepted: `${identifiers.agent}-kel-from-witness.cesr`,
  },
  {
    answer: "agent-oobi-sn1.cesr",
    identifier: identifiers.agent,
    accepted: `${identifiers.agent}-rot1-kel.cesr`,
  },
  {
    answer: "group-wit-oobi.cesr",
    identifier: identifiers.group,
    accepted: `${identifiers.group}-kel.cesr`,
  },
  {
    answer: "group-wit-oobi-sn1.cesr",
    identifier: identifiers.group,
    accepted: `${identifiers.group}-rot1-kel.cesr`,
  },
];

export const text = (s: string): Uint8Array => new TextEncoder().encode(s);

export const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export const same = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const digits = (n: number, width: number): string => {
  let out = "";
  for (let k = 0; k < width; k++) {
    out = alphabet[n % 64]! + out;
    n = Math.floor(n / 64);
  }
  return out;
};

/** One JSON message body with its version string, whose size counts the bytes of the whole body. */
export const body = (fields: Record<string, unknown>): Uint8Array => {
  const draft = JSON.stringify({ v: "KERI10JSON000000_", ...fields });
  const size = text(draft).length;
  return text(
    draft.replace(
      "KERI10JSON000000_",
      `KERI10JSON${size.toString(16).padStart(6, "0")}_`,
    ),
  );
};

/** An attachment group: the counter that counts the quadlets of `content`, then `content`. */
export const group = (content: string, big = false): Uint8Array => {
  if (content.length % 4 !== 0) throw new Error("a group is whole quadlets");
  const quadlets = content.length / 4;
  return text(
    (big ? `-0V${digits(quadlets, 5)}` : `-V${digits(quadlets, 2)}`) + content,
  );
};

/** A group of the given number of quadlets, filled with base64 text that includes counter-like runs. */
export const filler = (quadlets: number): string =>
  "-VAB".repeat(Math.ceil(quadlets)).slice(0, quadlets * 4);

export type Event = {
  t: string;
  i: string;
  s: string;
  d: string;
  p?: string;
  [k: string]: unknown;
};

/** An event of a synthetic log; digests and signatures are placeholders, as the selector does not check them. */
export const event = (
  t: string,
  i: string,
  s: number,
  d: string,
  p?: string,
): Event => ({
  t,
  i,
  s: s.toString(16),
  d,
  ...(p !== undefined ? { p } : {}),
});

/** A message: its body, then the attachment groups. */
export const message = (
  fields: Record<string, unknown>,
  ...groups: Uint8Array[]
): Uint8Array => concat(body(fields), ...groups);

/** A local HTTP server that answers each path with a status and bytes. */
export const serve = async (
  routes: Record<string, { status: number; bytes: Uint8Array }>,
  seen: string[] = [],
): Promise<{ origin: string; close(): Promise<void>; seen: string[] }> => {
  const server: Server = createServer((request, response) => {
    seen.push(`${request.method} ${request.url}`);
    const route = routes[request.url ?? ""];
    if (!route) {
      response.writeHead(404).end("not found");
      return;
    }
    response.writeHead(route.status, {
      "content-type": "application/cesr+json",
    });
    response.end(Buffer.from(route.bytes));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    seen,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
};

/** A port nothing listens on: the one a server had and gave back. */
export const closedPort = async (): Promise<number> => {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
};

/** What a test gives the program under test as the preloaded stand-in for the CIP-45 link and its wallet app. */
export const standInLink = (wallet: Record<string, unknown>) => ({
  nodeArgs: [
    "--import",
    new URL("./standin-register.js", import.meta.url).href,
  ],
  env: { SCKW_STANDIN_WALLET: JSON.stringify(wallet) },
});

/** What ends or rewrites a line when printed: line feed, carriage return, both, next line, the line and paragraph separators, an escape sequence. */
export const lineBreakers = [
  "\n",
  "\r",
  "\r\n",
  String.fromCharCode(0x85),
  String.fromCharCode(0x2028),
  String.fromCharCode(0x2029),
  String.fromCharCode(0x1b) + "[2K",
];

/** A line break, or any control character: nothing a refusal printed on one line may hold. */
export const breaksALine = new RegExp(
  "[\\p{Cc}" + String.fromCharCode(0x2028, 0x2029) + "]",
  "u",
);

import { createHash } from "node:crypto";

/** One request to the chain provider: a method, a path under the provider's base address, and an optional body. */
export type ProviderRequest = {
  method: "GET" | "POST";
  path: string;
  /** JSON sent as the body, or the hexadecimal of a binary body when `binary` is set. */
  body?: unknown;
  binary?: boolean;
};

export type ProviderResponse = { status: number; body: unknown };

/** The only door to the chain: every read, evaluation and submission goes through one of these. */
export type Transport = (request: ProviderRequest) => Promise<ProviderResponse>;

/** A transport over HTTP to a Koios base address; given a `token`, every request carries it as a bearer token. */
export const httpTransport =
  (base: string, token?: string): Transport =>
  async ({ method, path, body, binary }) => {
    const url = base.replace(/\/+$/, "") + path;
    const headers: Record<string, string> = {};
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      if (binary) {
        init.body = Buffer.from(String(body), "hex");
        headers["content-type"] = "application/cbor";
      } else {
        init.body = JSON.stringify(body);
        headers["content-type"] = "application/json";
      }
    }
    const response = await fetch(url, init);
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* a plain-text answer stays text */
    }
    return { status: response.status, body: parsed };
  };

/** The provider's answers with the token taken out, so that nothing sckw reports of them, whole or cut short, can carry it. */
export const withoutToken = (
  transport: Transport,
  token?: string,
): Transport => {
  if (token === undefined) return transport;
  const removed = "[token removed]";
  const asJson = JSON.stringify(token).slice(1, -1);
  const clean = (text: string): string =>
    text.replaceAll(asJson, removed).replaceAll(token, removed);
  return async (request) => {
    const { status, body } = await transport(request);
    return {
      status,
      body:
        typeof body === "string"
          ? clean(body)
          : (JSON.parse(clean(JSON.stringify(body))) as unknown),
    };
  };
};

export type Recording = {
  version: 1;
  network: string;
  entries: { request: ProviderRequest; response: ProviderResponse }[];
};

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );

/** What identifies a request in a recording: its method, path and body, with object keys in order. */
export const requestKey = (request: ProviderRequest): string =>
  createHash("sha256")
    .update(
      canonical([
        request.method,
        request.path,
        request.body ?? null,
        request.binary ?? false,
      ]),
    )
    .digest("hex");

/** A transport that answers from a recording and says plainly what it was never shown. */
export const replayTransport = (
  recording: Recording,
  seen?: ProviderRequest[],
): Transport => {
  const answers = new Map(
    recording.entries.map((e) => [requestKey(e.request), e.response]),
  );
  return async (request) => {
    seen?.push(request);
    const answer = answers.get(requestKey(request));
    if (answer === undefined)
      return {
        status: 599,
        body: `not recorded: ${request.method} ${request.path}`,
      };
    return answer;
  };
};

/** The body of one GET of a URL, as bytes: an answer of any status but 200 is a failure. */
export const httpGet = async (
  url: string,
  timeoutMilliseconds = 30_000,
): Promise<Uint8Array> => {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMilliseconds),
  });
  if (response.status !== 200)
    throw new Error(`the answer is status ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
};

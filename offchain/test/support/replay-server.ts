import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  replayTransport,
  type ProviderRequest,
  type Recording,
} from "../../src/chain/transport.js";

/** What the server was asked, as it arrived on the wire: the method, the path, the body kind and the `Authorization` header. */
export type Received = {
  method: string;
  path: string;
  binary: boolean;
  authorization: string | undefined;
};

export type ServerOptions = {
  /** Refuse with 401, before anything else, every request that does not carry exactly `Authorization: Bearer <token>`. */
  requireToken?: string;
  /**
   * Answer every request that carries an `Authorization` header with status 500 (or `status`) and an answer that quotes that header, as
   * a provider that echoes what it was sent. `padding` characters come before the quotation, so that a report cut at a
   * fixed length can fall inside the token.
   */
  echo?: { padding: number; json: boolean; status?: number };
};

/** An HTTP server that answers like a Koios provider from a recording, and keeps what it was asked. */
export const replayServer = async (
  recording: Recording,
  options: ServerOptions = {},
): Promise<{
  url: string;
  /** The requests it answered from the recording. */
  requests: ProviderRequest[];
  /** Every request that arrived, refused or not. */
  received: Received[];
  /** How many answers quoted a received `Authorization` header back. */
  echoed: () => number;
  close: () => Promise<void>;
}> => {
  const requests: ProviderRequest[] = [];
  const received: Received[] = [];
  let echoed = 0;
  const answer = replayTransport(recording, requests);
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", async () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const binary = req.headers["content-type"] === "application/cbor";
      const authorization = req.headers.authorization;
      received.push({
        method: req.method ?? "GET",
        path: req.url ?? "/",
        binary,
        authorization,
      });
      if (
        options.requireToken !== undefined &&
        authorization !== `Bearer ${options.requireToken}`
      ) {
        res.statusCode = 401;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ error: "a bearer token is required" }));
        return;
      }
      if (options.echo && authorization !== undefined) {
        echoed += 1;
        const quotation = `${"x".repeat(options.echo.padding)}${authorization}`;
        res.statusCode = options.echo.status ?? 500;
        res.setHeader("content-type", "application/json");
        res.end(
          options.echo.json
            ? JSON.stringify({ error: { message: quotation } })
            : quotation,
        );
        return;
      }
      const request: ProviderRequest = {
        method: req.method === "POST" ? "POST" : "GET",
        path: req.url ?? "/",
        ...(text === ""
          ? {}
          : {
              body: binary
                ? Buffer.concat(chunks).toString("hex")
                : JSON.parse(text),
            }),
        ...(binary ? { binary } : {}),
      };
      const response = await answer(request);
      res.statusCode = response.status;
      res.setHeader("content-type", "application/json");
      res.end(
        typeof response.body === "string"
          ? response.body
          : JSON.stringify(response.body),
      );
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    received,
    echoed: () => echoed,
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
};

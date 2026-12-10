import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  replayTransport,
  type ProviderRequest,
  type Recording,
} from "../../src/chain/transport.js";

/** An HTTP server that answers like a Koios provider from a recording, and keeps what it was asked. */
export const replayServer = async (
  recording: Recording,
): Promise<{
  url: string;
  requests: ProviderRequest[];
  close: () => Promise<void>;
}> => {
  const requests: ProviderRequest[] = [];
  const answer = replayTransport(recording, requests);
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", async () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const binary = req.headers["content-type"] === "application/cbor";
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
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
};

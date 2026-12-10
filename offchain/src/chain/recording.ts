//// TOOL: records the answers of a live provider into a recording that the tests replay. It is used by hand,
//// never by a command of the program, and no test cites a live answer as evidence.

import { writeFileSync } from "node:fs";
import {
  type ProviderRequest,
  type Recording,
  type Transport,
} from "./transport.js";

/** A transport that forwards to `inner` and keeps every answer; `save` writes them as a recording. */
export const recordingTransport = (
  inner: Transport,
  network: string,
): {
  transport: Transport;
  save: (file: string) => void;
  recording: Recording;
} => {
  const recording: Recording = { version: 1, network, entries: [] };
  const transport: Transport = async (request: ProviderRequest) => {
    const response = await inner(request);
    recording.entries.push({ request, response });
    return response;
  };
  return {
    transport,
    recording,
    save: (file) =>
      writeFileSync(file, JSON.stringify(recording, null, 2) + "\n"),
  };
};

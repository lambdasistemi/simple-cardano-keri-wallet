import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { Chain, ChainOutput } from "./chain/chain.js";

type Node = any;

/**
 * The instant, in milliseconds, an attestation states: the ninth field of the facts record that is the inline datum of the output
 * that holds its token. It reads nothing else: whether the attestation names the checkpoint's state, is minted and is young enough
 * is the script's to decide.
 */
export const attestedAt = (output: ChainOutput): number | undefined => {
  if (output.datum === undefined) return undefined;
  let json: Node;
  try {
    json = JSON.parse(
      C.PlutusData.from_hex(output.datum).to_json(
        C.PlutusDatumSchema.DetailedSchema,
      ),
    );
  } catch {
    return undefined;
  }
  const at = json?.fields?.[8];
  return Number(json?.constructor) === 0 &&
    json.fields.length === 10 &&
    typeof at?.int !== "undefined"
    ? Number(at.int)
    : undefined;
};

/** The output that carries an attestation of the policy, as the chain provider lists it: the first with its facts as an inline datum. */
export const findAttestation = async (
  chain: Chain,
  policy: string,
): Promise<ChainOutput | undefined> =>
  (await chain.holdersOfPolicy(policy)).find(
    (o) => attestedAt(o) !== undefined,
  );

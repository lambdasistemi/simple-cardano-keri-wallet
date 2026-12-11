// Preloaded into the program under test (`node --import`): the packages of the CIP-45 link are answered by stand-ins, so that the
// program's own wiring runs — it opens the link, shows its address, asks the wallet app — with a wallet app whose answer a test gives.
import { register } from "node:module";

register("./standin-hooks.js", import.meta.url);

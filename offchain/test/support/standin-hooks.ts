type Resolve = (
  specifier: string,
  context: unknown,
) => Promise<{ url: string; shortCircuit?: boolean }>;

const standIns: Record<string, string> = {
  "webrtc-polyfill": new URL("./standin-webrtc.js", import.meta.url).href,
  "@fabianbormann/cardano-peer-connect": new URL(
    "./standin-peer-connect.js",
    import.meta.url,
  ).href,
};

export const resolve = async (
  specifier: string,
  context: unknown,
  next: Resolve,
): Promise<{ url: string; shortCircuit?: boolean }> =>
  standIns[specifier]
    ? { url: standIns[specifier], shortCircuit: true }
    : next(specifier, context);

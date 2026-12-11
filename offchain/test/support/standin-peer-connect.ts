// The application side of CIP-45, as `@fabianbormann/cardano-peer-connect` offers it to the program, with a wallet app that answers
// `getKeriIdentifier` with the JSON the test put in SCKW_STANDIN_WALLET.
type Options = { onApiInject: (name: string) => void };

class DAppPeerConnect {
  constructor(options: Options) {
    const answer = JSON.parse(process.env.SCKW_STANDIN_WALLET ?? "{}");
    const g = globalThis as unknown as {
      cardano: Record<string, { enable(): Promise<unknown> }>;
    };
    g.cardano["standin"] = {
      enable: async () => ({
        experimental: {
          getKeriIdentifier: async () => answer,
          signKeri: async () => {
            throw new Error("a key event log is not signed");
          },
        },
      }),
    };
    queueMicrotask(() => options.onApiInject("standin"));
  }
  getAddress(): string {
    return "standin-link-address";
  }
  generateIdenticon(): void {}
  getIdenticon(): null {
    return null;
  }
  shutdownServer(): void {}
}

export default { DAppPeerConnect };

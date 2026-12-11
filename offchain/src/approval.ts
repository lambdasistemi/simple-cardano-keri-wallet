import { decodeSignature } from "./layouts/cesr.js";
import type { Approver } from "./pay.js";
import { Refusal } from "./refusal.js";

/** The part of the wallet app's API that signs for a KERI identifier. */
export type WalletApi = {
  experimental: {
    getKeriIdentifier(): Promise<{ id: string; oobi?: string }>;
    signKeri(identifier: string, payload: string): Promise<string>;
  };
};

/** A CIP-45 session waiting for a wallet app: the address to show, the app's API once it connects, and a way to end it. */
export type Link = {
  address: string;
  wallet: Promise<WalletApi>;
  close(): void;
};
export type OpenLink = () => Promise<Link>;

// the specifier is not a literal so that the compiler does not read these packages' own, unchecked declarations
const optional = (name: string): string => name;

const trackers = ["wss://tracker.webtorrent.dev:443/announce"];

/** The application side of CIP-45 over WebRTC, with the stand-ins for the browser parts a terminal program lacks. */
export const openCip45Link: OpenLink = async () => {
  const { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate } =
    (await import(optional("webrtc-polyfill"))) as any;
  Object.assign(globalThis, {
    RTCPeerConnection,
    RTCSessionDescription,
    RTCIceCandidate,
  });
  const g = globalThis as any;
  g.window = globalThis;
  g.cardano = g.cardano ?? {};
  const store = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k) : null),
    setItem: (k: string, v: unknown) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  const { DAppPeerConnect } = (
    (await import(optional("@fabianbormann/cardano-peer-connect"))) as any
  ).default;
  let injected!: (name: string) => void;
  const waiting = new Promise<string>((done) => (injected = done));
  const dapp = new DAppPeerConnect({
    dAppInfo: { name: "sckw", url: "http://localhost" },
    announce: trackers,
    loggingEnabled: false,
    verifyConnection: (
      _info: unknown,
      accept: (ok: boolean, remember: boolean) => void,
    ) => accept(true, false),
    onApiInject: (name: string) => injected(name),
  });
  // the identicon is drawn on an HTML canvas; a terminal program has none
  dapp.generateIdenticon = () => {};
  dapp.getIdenticon = () => null;
  return {
    address: dapp.getAddress(),
    wallet: waiting.then(
      (name) => g.cardano[name].enable() as Promise<WalletApi>,
    ),
    close: () => dapp.shutdownServer(),
  };
};

/** Show the link of a session: a QR code and the text, and say how long the wait is. */
export const announceLink = async (
  link: Link,
  options: {
    waiting: string;
    timeoutSeconds: number;
    report: (line: string) => void;
    /** Draw a QR code of the text; the default draws it in the terminal. */
    showQr?: (text: string) => Promise<string>;
  },
): Promise<void> => {
  const qr =
    options.showQr ??
    (async (t: string) =>
      new Promise<string>(async (done) =>
        (await import("qrcode-terminal")).default.generate(
          t,
          { small: true },
          done,
        ),
      ));
  options.report(await qr(link.address));
  options.report(`link for the wallet app: ${link.address}`);
  options.report(
    `waiting up to ${options.timeoutSeconds} seconds for the wallet app to ${options.waiting}`,
  );
};

/** What `work` gives, or a refusal saying `failure` when it takes longer than the time given. */
export const within = async <T>(
  seconds: number,
  work: Promise<T>,
  failure: string,
): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Refusal(failure)), seconds * 1000);
  });
  try {
    return await Promise.race([timeout, work]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Ask a wallet app, reached by CIP-45, to sign the text of a payment with the wallet's identity. The address of the link is shown as
 * a QR code and as text; the app is expected to answer within the time given.
 */
export const cip45Approver = (options: {
  identifier: string;
  timeoutSeconds: number;
  report: (line: string) => void;
  /** Draw a QR code of the text; the default draws it in the terminal. */
  showQr?: (text: string) => Promise<string>;
  open?: OpenLink;
}): Approver => ({
  approve: async (text) => {
    const link = await (options.open ?? openCip45Link)();
    try {
      await announceLink(link, {
        waiting: "connect and sign",
        timeoutSeconds: options.timeoutSeconds,
        report: options.report,
        showQr: options.showQr,
      });
      return await within(
        options.timeoutSeconds,
        (async () => {
          const wallet = await link.wallet;
          const { id } = await wallet.experimental.getKeriIdentifier();
          if (id !== options.identifier)
            throw new Refusal(
              `the wallet app is the identity ${id.slice(0, 8)}…, not the wallet's identity ${options.identifier.slice(0, 8)}…`,
            );
          const answer = await wallet.experimental.signKeri(
            id,
            Buffer.from(text).toString("utf8"),
          );
          try {
            return decodeSignature(answer);
          } catch {
            throw new Refusal(
              "the wallet app's answer is not a CESR Ed25519 signature",
            );
          }
        })(),
        `the wallet app did not sign within ${options.timeoutSeconds} seconds`,
      );
    } finally {
      link.close();
    }
  },
});

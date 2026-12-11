/** One message of a CESR stream: its body, the attachment groups that follow it, and where both lie in the stream. */
export type FramedMessage = {
  /** Where the body starts, and where it ends (the attachments start there). */
  start: number;
  bodyEnd: number;
  /** Where the attachments end: the start of the next message, or the end of the stream. */
  end: number;
  body: Uint8Array;
  attachments: Uint8Array;
  t?: string;
  i?: string;
  s?: string;
  d?: string;
  p?: string;
};

export const frameStream = (_stream: Uint8Array): FramedMessage[] => {
  throw new Error("not implemented");
};

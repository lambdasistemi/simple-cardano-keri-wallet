declare module "qrcode-terminal" {
  const qrcode: {
    generate(
      text: string,
      options: { small: boolean },
      show: (text: string) => void,
    ): void;
  };
  export default qrcode;
}

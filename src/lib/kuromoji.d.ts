// The parts of kuromoji (a Japanese word splitter, Apache-2.0) that romanize.ts uses. Its browser build is a plain
// script bundle without types.
declare module "kuromoji/build/kuromoji.js" {
  export interface IpadicToken {
    surface_form: string;
    pos: string;
    pos_detail_1: string;
    reading?: string;
    pronunciation?: string;
  }
  export interface Tokenizer {
    tokenize(text: string): IpadicToken[];
  }
  export function builder(options: { dicPath: string }): { build(callback: (err: unknown, tokenizer: Tokenizer) => void): void };
  const kuromoji: { builder: typeof builder };
  export default kuromoji;
}

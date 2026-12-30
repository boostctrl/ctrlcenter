import type { ArticleNode } from "./article";

// How long a story takes to read (#1433), in whole minutes, by its words at the
// pace most people read at (about 230 a minute). Chinese and Japanese have no
// spaces to count words by, and are read some 300 characters a minute; nor have
// Thai, Lao, Khmer and Burmese, whose words are some five letters. An estimate
// all the same: the page says "min read", and nothing goes by it.
const WORDS_A_MINUTE = 230;
const CHARACTERS_A_MINUTE = 300;
const LETTERS_A_WORD = 5;
const CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const UNSPACED = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’.,-]*/gu;

export function readingMinutes(nodes: readonly ArticleNode[]): number {
  let words = 0;
  let characters = 0;
  const count = (text: string) => {
    characters += text.match(CHARACTER)?.length ?? 0;
    words += (text.match(UNSPACED)?.length ?? 0) / LETTERS_A_WORD;
    words += text.replace(CHARACTER, " ").replace(UNSPACED, " ").match(WORD)?.length ?? 0;
  };
  const walk = (all: readonly ArticleNode[]) => {
    for (const node of all) {
      if (typeof node === "string") count(node);
      else if (node.children) walk(node.children);
    }
  };
  walk(nodes);
  return Math.max(1, Math.round(words / WORDS_A_MINUTE + characters / CHARACTERS_A_MINUTE));
}

// Whitespace for JS, to align with Rust's split_whitespace
const word_separators = /[^\S\uFEFF]+/g;

export const calculate_excerpt_region = (
  word_positions: PagefindWordLocation[],
  excerpt_length: number,
): number => {
  if (word_positions.length === 0) {
    return 0;
  }

  let words: number[] = [];
  for (const word of word_positions) {
    words[word.location] = words[word.location] || 0;
    words[word.location] += word.balanced_score;
  }

  if (words.length <= excerpt_length) {
    return 0;
  }

  let densest = words
    .slice(0, excerpt_length)
    .reduce((partialSum, a) => partialSum + a, 0);
  let working_sum = densest;
  let densest_at: number[] = [0];

  for (let i = 0; i < words.length; i++) {
    const boundary = i + excerpt_length;
    working_sum += (words[boundary] ?? 0) - (words[i] ?? 0);
    if (working_sum > densest) {
      densest = working_sum;
      densest_at = [i];
    } else if (
      working_sum === densest &&
      densest_at[densest_at.length - 1] === i - 1
    ) {
      densest_at.push(i);
    }
  }

  let midpoint = densest_at[Math.floor(densest_at.length / 2)];
  return midpoint;
};

export type ExcerptResult = { excerpt: string; plain_excerpt: string };

// CUSTOM CHANGE START: share indexed text and excerpt formatting with occurrence excerpts.
export const split_excerpt_content = (content: string) => {
  // If segmentation was run on the backend, count words by ZWS boundaries.
  const segmented = content.includes("\u200B");
  return {
    words: content.split(segmented ? "\u200B" : word_separators),
    joiner: segmented ? "" : " ",
  };
};

type ExcerptContent = ReturnType<typeof split_excerpt_content>;

const excerpt_window = (
  start: number,
  length: number,
  startcap: number,
  endcap: number,
) => {
  if (endcap - startcap < length) {
    length = endcap - startcap;
  }

  if (start + length > endcap) {
    start = endcap - length;
  }
  if (start < startcap) {
    start = startcap;
  }

  return { start, end: start + length };
};

const format_excerpt = (
  words: string[],
  joiner: string,
  truncated_start: boolean,
  truncated_end: boolean,
  ellipsis?: string,
): string => {
  const pre = ellipsis && truncated_start ? `${ellipsis}${joiner}` : "";
  const post = ellipsis && truncated_end ? `${joiner}${ellipsis}` : "";
  return pre + words.join(joiner).trim() + post;
};

const mark_word = (word: string): string => `<mark>${word}</mark>`;

export const build_occurrence_excerpt = (
  content: ExcerptContent,
  match: PagefindOccurrenceRange,
  length: number,
  ellipsis: string,
): PagefindOccurrenceExcerpt => {
  const { words, joiner } = content;
  const { start: first, end: last } = match;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) ||
      first < 0 || last < first || last >= words.length) {
    throw new RangeError("Pagefind occurrence is outside the indexed text");
  }

  const match_length = last - first + 1;
  // Never cut off part of a phrase just to meet the configured length.
  length = Number.isFinite(length) ? Math.max(match_length, Math.floor(length)) : match_length;
  const { start, end } = excerpt_window(
    first - Math.floor((length - match_length) / 2),
    length,
    0,
    words.length,
  );
  const snippet = words.slice(start, end);
  const escape_html = (text: string) => text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const marked = snippet.map((word, index) => {
    const location = start + index;
    const escaped = escape_html(word);
    return location >= first && location <= last ? mark_word(escaped) : escaped;
  });

  return {
    start: first,
    end: last,
    excerpt: format_excerpt(marked, joiner, start > 0, end < words.length, escape_html(ellipsis)),
    plain_excerpt: format_excerpt(snippet, joiner, start > 0, end < words.length, ellipsis),
  };
};
// CUSTOM CHANGE END

export const build_excerpt = (
  content: string,
  start: number,
  length: number,
  locations: number[],
  not_before?: number,
  not_from?: number,
  ellipsis?: string,
): ExcerptResult => {
  // CUSTOM CHANGE START: use the shared excerpt formatting for existing excerpts too.
  const { words: fragment_words, joiner } = split_excerpt_content(content);
  const endcap = not_from ?? fragment_words.length;
  const startcap = not_before ?? 0;
  const window = excerpt_window(start, length, startcap, endcap);
  const format = () => format_excerpt(
    fragment_words.slice(window.start, window.end),
    joiner,
    window.start > startcap,
    window.end < endcap,
    ellipsis,
  );
  const plain_excerpt = format();
  // CUSTOM CHANGE END

  for (let word of locations) {
    if (fragment_words[word]?.startsWith(`<mark>`)) {
      // It's possible to have a word come up as multiple search hits
      continue;
    }
    fragment_words[word] = mark_word(fragment_words[word]); // CUSTOM CHANGE
  }

  const excerpt = format(); // CUSTOM CHANGE

  return { excerpt, plain_excerpt };
};

export const extract_words = (
  content: string,
  locations: number[],
): string[] => {
  const { words: fragment_words } = split_excerpt_content(content); // CUSTOM CHANGE

  return locations.map((l) => fragment_words[l]);
};

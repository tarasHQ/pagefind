---
title: "Custom fork changes"
nav_title: "Custom fork changes"
nav_section: Search API
---

This fork adds exact-phrase occurrence ranges and per-occurrence excerpts to the [JavaScript search API](/docs/api/). Each search result still represents one page. These features require the fork's matching JavaScript and WebAssembly assets; they are not part of the standard Pagefind API.

## Exact phrase occurrences

For a fully quoted search, each result has a `phraseMatches` array containing every distinct indexed body occurrence:

```js
const pagefind = await import("/pagefind/pagefind.js");
const search = await pagefind.search('"anima animus"');

for (const result of search.results) {
    console.log(result.phraseMatches.length); // body occurrence count
    console.log(result.phraseMatches); // e.g. [{ start: 2, end: 3 }, { start: 8, end: 9 }]
}
```

The ranges are sorted in page order and include overlapping matches. `start` and `end` are inclusive Pagefind indexed word or segment positions, not character offsets or links into the page. Pagefind's normal matching and normalization rules apply, so these are not necessarily literal character-for-character matches.

The array is available before calling `data()`. It is empty when an exact result matches only metadata, and is absent for ordinary unquoted searches. An empty array does **not** mean the page failed to match. The existing `words` field and page-level results are not replaced by these ranges.

## Excerpts for individual occurrences

Call `occurrenceExcerpts()` on a result to load snippets around its body matches. Ordinary searches use the positions in `words`; fully quoted searches use `phraseMatches`. Each snippet highlights only its selected word, segment, or phrase range.

```js
const search = await pagefind.search('"anima animus"');
const result = search.results[0];

if (result) {
    // For an ordinary search, this counts reported word positions instead.
    const count = (result.phraseMatches ?? result.words).length;
    const excerpts = await result.occurrenceExcerpts({ offset: 0, limit: 10 });

    for (const item of excerpts) {
        console.log(item.start, item.end); // inclusive indexed positions
        console.log(item.excerpt);        // HTML with <mark> around the occurrence
        console.log(item.plain_excerpt);  // plain text without highlighting
    }
}
```

- `offset` is a zero-based **occurrence** index, not a word position; it defaults to `0`. `limit` defaults to `10`. Both must be non-negative safe integers. A limit of `0` or an offset past the end returns an empty array. Increase the offset to load subsequent batches.
- Excerpts are returned in page order; nearby excerpts can repeat context. A result without body positions returns an empty array, including metadata-only matches. Keep the page result if you want to show metadata matches.
- The method loads the page fragment on demand and shares its cache with `data()`; neither method must be called before the other. Use `data()` when you also need the page URL, title, or other result data.
- Excerpts use the configured `excerptLength` and `excerptEllipsis`. A phrase longer than `excerptLength` is still shown in full.
- `excerpt` escapes page text and inserts `<mark>` elements, so it can be rendered as HTML. `plain_excerpt` is unescaped text: render it as text, not HTML. Escape or otherwise safely handle raw metadata such as the title separately.

The standard page excerpt and section sub-results do not automatically become per-occurrence snippets. A custom search interface must call this method and decide how many excerpts to display. Loading very large batches can be expensive.

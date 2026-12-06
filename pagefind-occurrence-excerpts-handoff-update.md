## 15. Later update: per-occurrence search-result excerpts

This section records subsequent decisions and work. It supersedes earlier statements that the desired UI was undecided or that the fork had no way to generate per-occurrence excerpts. Earlier benchmark and compatibility results still apply only to the earlier prototype; they are not measurements of this newer excerpt feature.

### Working arrangement and parallel work

Taras moved the active Pagefind project into WSL and opened it in VS Code through the remote connection. Relative project paths were available to the assistant in this task. The WSL checkout described earlier was used; do not assume any Windows copy is synchronized.

In a separate task, Taras is establishing a fork workflow that builds binaries for multiple systems using GitHub Actions. A `FORK-WORKFLOW.md` and `.github/workflows/custom-build.yml` were present when inspected, but this task did not verify a successful GitHub Actions run or deployment. Treat the workflow as parallel work and preserve its changes.

### Agreed search experience

Search remains entirely in the visitor's browser. Taras does **not** want Pagefind's separate destination-page highlighting feature or changes to the website's existing navigation.

The desired Quartz search window keeps one result per matching page and displays occurrence excerpts beneath it:

- Ordinary query such as `anima animus`: one excerpt per reported matching indexed word position, with the selected word or segment highlighted in that excerpt.
- Fully quoted exact query such as `"anima animus"`: one excerpt per reported `phraseMatches` range, with the selected indexed phrase words or segments highlighted.
- Nearby excerpts can repeat surrounding context. No grouping or merging of overlapping excerpts was requested. Overlapping phrase ranges are treated independently.
- Quartz is intended to prevent common words such as `the`, `of`, and `in` in ordinary searches; this task did not implement or precisely specify that rule. Do not assume it applies to quoted searches.
- Quartz controls presentation and how many excerpts are displayed or loaded at once. There is no requirement to render all occurrences immediately.

These are indexed occurrences under Pagefind's own matching and normalization rules, not necessarily literal character-for-character matches. Positions are not DOM offsets or direct navigation links. A body occurrence count is a count of reported indexed positions/ranges, not necessarily a count of visually distinct strings.

A separate Quartz task reported that `custom-features/search/SiteSearchController.ts` currently displays one Pagefind `plain_excerpt` per page, as plain text, and does not use Pagefind's highlighted excerpt, word locations, or section sub-results to produce per-occurrence snippets. This report was not independently inspected in the Pagefind task. Existing Pagefind section sub-results are section-based, not reliably one excerpt per occurrence.

### Implemented Pagefind API

Each search result now has a new lazy method:

```js
const search = await pagefind.search(query);
const result = search.results[0];

if (result) {
  const count = (result.phraseMatches ?? result.words).length;
  const excerpts = await result.occurrenceExcerpts({ offset: 0, limit: 10 });
}
```

`occurrenceExcerpts()` returns an array of objects shaped like:

```js
{
  start: 12,                  // inclusive indexed word/segment position
  end: 13,                    // inclusive indexed word/segment position
  excerpt: '... <mark>anima</mark> <mark>animus</mark> ...',
  plain_excerpt: '... anima animus ...'
}
```

The shown content and positions are illustrative. `excerpt` escapes page text and adds `<mark>` tags around each indexed word or segment in the selected range; `plain_excerpt` is literal text without highlighting markup. The method chooses `phraseMatches` for exact results and `words` for ordinary results. Exact metadata-only results use the authoritative empty phrase range list rather than falling back to legacy `words`. Ordinary results without body positions likewise return no occurrence excerpts; the page result itself should not be discarded just because it has none.

`offset` is a zero-based occurrence index, not a word position; it defaults to `0`. `limit` defaults to `10`, can be `0`, and determines the maximum returned in that call. Both must be non-negative safe integers. A batch past the end returns `[]`. Use subsequent offsets for later batches; requesting an extremely large batch can still be expensive. Excerpts use the configured `excerptLength` and `excerptEllipsis`; if a phrase is longer than the excerpt length, the whole indexed phrase is included.

The method does not require calling `data()` first. It loads the same indexed page fragment on demand and shares the cached fragment with `data()`. It caches split indexed text for fragments where occurrence excerpts are requested, rather than splitting the whole fragment for every excerpt or batch. The new method is available in worker and main-thread paths, including results returned by `search()` and `debouncedSearch()`.

The new API does not change the original `words`, intended ranking, or the normal contents of standard excerpts and sub-results. However, the implementation **does change how `data()` constructs its returned fragment**: it makes a shallow copy of the cached fragment before applying query-specific fields instead of mutating the shared cached fragment itself. This prevents one search's hydrated top-level fields from being overwritten by another, but is a real object-identity/mutation behavior change; do not claim strict backward compatibility or that all existing behavior is unchanged. Nested objects are not deep-cloned. The new browser fixture checks relevant query isolation and existing excerpt output, not every concurrency or consumer-mutation scenario. The prior baseline comparisons predate this change.

### Files changed for occurrence excerpts

All edits were marked with `CUSTOM CHANGE` comments, including changes to existing files; preserve these markers and any parallel user edits.

- `pagefind_web_js/lib/excerpt.ts`: shares indexed-text splitting, excerpt window and formatting helpers with existing excerpt construction; adds occurrence excerpt generation with only the selected range highlighted. It handles zero-width segment boundaries, page boundaries, phrases longer than the normal excerpt length, and escaping of page text for the highlighted HTML output. Existing excerpt-generation logic was refactored to share helpers; do not assume byte-for-byte compatibility beyond the tested cases.
- `pagefind_web_js/lib/coupled_search.ts`: adds lazy occurrence excerpt loading, batch validation, per-fragment split-content caching, and the result method; shallow-copies cached fragment data for query-specific hydration.
- `pagefind_web_js/lib/pagefind_worker.ts` and `pagefind_web_js/lib/search_wrapper.ts`: make both `data()` and `occurrenceExcerpts()` available through worker callback IDs for normal and debounced searches; maintain callback cleanup. Main-thread mode uses the direct methods.
- `pagefind_web_js/types/index.d.ts`: documents the method, its batch options and returned range/excerpt shape.
- `pagefind_ui/default/_dev_files/pagefind/_pagefind_stub.ts`: adds an empty method to the development stub; the stub does not simulate real occurrences.
- `docs/content/docs/api.md`: documents the fork-specific API and its pagination.
- `pagefind_web_js/tests/occurrence_excerpts.test.ts`: adds focused JavaScript unit tests.
- `pagefind/integration_tests/exact_phrase/occurrence-excerpts.toolproof.yml`: adds browser integration coverage for ordinary/exact searches, batching, lazy fragment loading, metadata-only results, existing excerpt behavior and both execution modes.
- `pagefind/integration_tests/multilingual/pagefind-highlights-the-segment-a-match-starts-in.toolproof.yml`: extends an existing Chinese browser fixture to check occurrence excerpt generation after `data()`.

### Observed build and test results for this later work

Taras ran commands in WSL; the assistant had no terminal access. The release build completed successfully; the output showed warnings for deprecated `std::u8::MAX` and unused manifest dependencies `async-compression` and `bit-set`. Those warnings were not investigated or fixed in this task.

Using Toolproof 0.18.0 with `--skiphooks` and the rebuilt local assets/executable:

- `pagefind/integration_tests/exact_phrase`: **4 passed** after correcting a test expectation. The new test checks ordinary and quoted occurrences, normal and debounced searches, worker and main-thread modes, batch offsets/limits and query isolation for the fixture. The first run failed because expected excerpts omitted a period Pagefind added to the indexed paragraph; the fixture expectations were corrected, and the rerun passed.
- `pagefind/integration_tests/multilingual`: **19 passed**, including the extended Chinese segment-highlight test after `data()`.

These were automated browser tests using the locally configured browser, not a test of Quartz's actual UI or all browsers/languages. The earlier handoff documents earlier Rust and JavaScript results; the output of a fresh `(cd pagefind_web_js && npm test)` run after adding `occurrence_excerpts.test.ts` was **not provided** in this task. Run it and record the outcome rather than assuming the new unit tests passed. No new per-occurrence excerpt performance benchmarks or exhaustive baseline compatibility comparisons were reported.

Relevant commands from the project root:

```bash
(cd pagefind_web_js && npm test)
npx -y toolproof@0.18.0 --skiphooks --path pagefind/integration_tests/exact_phrase --concurrency 1 --timeout 45 --browser-timeout 30
npx -y toolproof@0.18.0 --skiphooks --path pagefind/integration_tests/multilingual --concurrency 1 --timeout 45 --browser-timeout 30
```

`--skiphooks` assumes the executable already embeds the current browser assets. For a JavaScript-only change, `just build-web-js && just build-main` can refresh the browser assets and release executable if matching previously built WASM and other required vendor assets are already present. Use the full documented build if they are absent or stale; the WASM build clears `pagefind/vendor/wasm/*` as described earlier.

### What remains

1. Run and record the current JavaScript unit-test results; address any failures before treating the implementation as fully verified.
2. Inspect/review the current Git state and diff, including the new files and the cached-fragment copying behavior. Preserve unrelated changes and `CUSTOM CHANGE` markers.
3. Complete and verify the fork's binary build/distribution workflow separately; use matching patched browser assets and WASM. Do not assume the CI artifacts or Quartz deployment are verified.
4. Implement the Quartz display in its repository: load a page's title/URL using `data()`, call `occurrenceExcerpts()` in suitable batches, and safely render the highlighted output. Handle metadata-only page matches without presenting an empty body list as no page match. The exact UI and limits still need implementation and testing.
5. Preview the actual site with repeated ordinary and quoted matches, metadata-only results, different excerpt boundaries and a large number of occurrences. Validate safe HTML rendering, ordinary-search stop-word policy, browser/CDN asset consistency and performance on target devices. No destination-page highlighting is planned.
6. Reassess whether the public fork API and the fragment-object behavior need further hardening; current test coverage and prior synthetic measurements are not exhaustive.

End of later per-occurrence excerpt update.

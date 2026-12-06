// CUSTOM CHANGE START: occurrence excerpt unit tests.
import test from "ava";
import type * as external from "../types/index";

import { build_occurrence_excerpt, split_excerpt_content } from "../lib/excerpt";

test("ordinary occurrences highlight only the selected word", (t) => {
  const content = split_excerpt_content("before anima animus after");
  t.deepEqual(build_occurrence_excerpt(content, { start: 1, end: 1 }, 4, "…"), {
    start: 1,
    end: 1,
    excerpt: "before <mark>anima</mark> animus after",
    plain_excerpt: "before anima animus after",
  });
  t.is(build_occurrence_excerpt(content, { start: 2, end: 2 }, 4, "…").excerpt,
    "before anima <mark>animus</mark> after");
});

test("long exact phrases stay whole and overlapping ranges are independent", (t) => {
  const content = split_excerpt_content("before a a a after");
  for (const start of [1, 2]) {
    t.deepEqual(build_occurrence_excerpt(content, { start, end: start + 1 }, 1, "…"), {
      start,
      end: start + 1,
      excerpt: "… <mark>a</mark> <mark>a</mark> …",
      plain_excerpt: "… a a …",
    });
  }
});

test("occurrence excerpts clamp at both page boundaries", (t) => {
  const content = split_excerpt_content("one two three four five");
  t.is(build_occurrence_excerpt(content, { start: 0, end: 0 }, 3, "…").excerpt,
    "<mark>one</mark> two three …");
  t.is(build_occurrence_excerpt(content, { start: 4, end: 4 }, 3, "…").excerpt,
    "… three four <mark>five</mark>");
});

test("occurrence excerpts use indexed segments without adding spaces", (t) => {
  const content = split_excerpt_content("學生\u200B在\u200B學\u200B校\u200B裡");
  t.deepEqual(build_occurrence_excerpt(content, { start: 2, end: 3 }, 4, "…"), {
    start: 2,
    end: 3,
    excerpt: "…在<mark>學</mark><mark>校</mark>裡",
    plain_excerpt: "…在學校裡",
  });
});

test("occurrence excerpts escape markup and preserve literal text", (t) => {
  const content = split_excerpt_content("before <mark>&amp;</mark> after");
  t.deepEqual(build_occurrence_excerpt(content, { start: 1, end: 1 }, 1, "<&>"), {
    start: 1,
    end: 1,
    excerpt: "&lt;&amp;&gt; <mark>&lt;mark&gt;&amp;amp;&lt;/mark&gt;</mark> &lt;&amp;&gt;",
    plain_excerpt: "<&> <mark>&amp;</mark> <&>",
  });
});

test("occurrence excerpts reject positions outside the text", (t) => {
  const content = split_excerpt_content("one two");
  for (const match of [{ start: 0, end: 2 }, { start: 1, end: 0 }, { start: -1, end: 0 }]) {
    t.throws(() => build_occurrence_excerpt(content, match, 2, "…"), { instanceOf: RangeError });
  }
});
// CUSTOM CHANGE END

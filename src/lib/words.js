// Small bits of English.

// "a film", "an album": the article for a lower-case noun.
export function withArticle(noun) {
  const n = String(noun ?? "");
  return `${/^[aeiou]/i.test(n) ? "an" : "a"} ${n}`;
}

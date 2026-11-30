export function reviewFindings(reviews) {
  const submitted = reviews.filter((r) => r.submitted && !r.restricted),
    preferences = new Set(submitted.map((r) => r.preference).filter(Boolean));
  const preference =
    preferences.size > 1
      ? "Participants recorded different preferred alternatives."
      : preferences.size === 1
        ? "All recorded choices favor one alternative."
        : "No participant recorded a preferred alternative.";
  const tradeoffs = [];
  for (const [i, a] of submitted.entries()) {
    if (!a.factsAccepted || !a.preference || !a.considered.length) continue;
    for (const b of submitted.slice(i + 1)) {
      if (!b.factsAccepted || !b.preference || a.preference === b.preference)
        continue;
      if (
        a.considered.length === b.considered.length &&
        a.considered.every((e) => b.considered.includes(e))
      )
        tradeoffs.push([a.actor, b.actor]);
    }
  }
  return { preference, tradeoffs };
}

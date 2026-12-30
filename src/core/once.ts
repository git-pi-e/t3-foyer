// A memory of one answer, for work that many parts of the page ask for with the same values.
// No React and no T3 imports, so it runs in plain Node tests.

/**
 * Gives `work` back with a memory of its last call: the same values in give the same answer out, the object itself.
 * Only for work without side effects, on values that are replaced when they change and never edited in place.
 */
export function lastOf<A extends ReadonlyArray<unknown>, R>(work: (...values: A) => R): (...values: A) => R {
  let last: { readonly values: A; readonly answer: R } | null = null;
  return (...values) => {
    const isSame = last !== null && last.values.length === values.length && last.values.every((value, index) => Object.is(value, values[index]));
    if (!isSame) last = { values, answer: work(...values) };
    return last!.answer;
  };
}

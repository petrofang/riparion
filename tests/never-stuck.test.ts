import { describe, expect, it } from 'vitest';
import { CaseBook, CORE_CLUE } from '../src/nature/CaseFile';
import { Expedition, type StoryCase } from '../src/nature/Expedition';
import { Land } from '../src/nature/Land';
import { Reasoning, SHAPES } from '../src/nature/Reasoning';
import { argueThrough } from './argue';

/** Every way of having enough, for a question with this many clues. */
function* subsets<T>(all: readonly T[]): Generator<T[]> {
  for (let bits = 0; bits < 1 << all.length; bits++) yield all.filter((_, i) => bits & (1 << i));
}

describe('a question the game calls ready', () => {
  const { cases } = new Expedition(new Land(() => 0, (x) => Math.abs(x))).cases;

  it.each(SHAPES.map((s) => s.case))('%s can be answered at once, by thinking alone, whatever was found', (id) => {
    const c = cases.find((x) => x.id === id) as StoryCase;
    const stuck: string[] = [];
    let ready = 0;
    for (const have of subsets([...c.clues, ...(c.core ? [CORE_CLUE] : [])])) {
      const book = new CaseBook(cases, { isFound: (k) => have.includes(k), nameOf: (k) => k });
      new Reasoning(book);
      // Whatever must be solved before this one has been.
      book.load({ cases: Object.fromEntries([...(c.requires?.solved ?? []).map((x) => [x, { solved: { hypothesis: 'any', clues: [] } }]), ...(have.includes(CORE_CLUE) ? [[id, { coreRead: true }]] : [])]) });
      if (book.progress(id).status !== 'ready') continue;
      ready++;
      // Whatever they thought at first.
      for (const h of c.hypotheses) {
        const r = new Reasoning(book);
        argueThrough(r, c, h.id);
        if (!r.conclusion(id)) stuck.push(`${have.join(' + ')}, having thought ${h.id}`);
      }
    }
    expect(ready).toBeGreaterThan(0);
    expect(stuck).toEqual([]);
  });
});

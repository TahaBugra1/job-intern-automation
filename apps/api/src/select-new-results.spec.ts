import { selectNewResults } from './select-new-results.js';

describe('selectNewResults', () => {
  // Every letter is a company.
  it.each([
    ['room for all', 'ABC', 'A', 2, 'BC', 1, false],
    ['more new ones than the limit', 'ABCD', 'A', 2, 'BC', 1, true],
    ['the same search again', 'ABCD', 'ABC', 2, 'D', 3, false],
    ['nothing new', 'ABCD', 'ABCD', 2, '', 4, false],
    ['a limit that is not reached', 'ABCD', '', 25, 'ABCD', 0, false],
    ['a result this search did not match', 'AB', 'AX', 25, 'B', 1, false],
  ])(
    'handles %s',
    (_, matched, present, limit, selected, alreadyPresent, limitReached) => {
      expect(
        selectNewResults(new Set(matched), new Set(present), limit),
      ).toEqual({ selected: selected.split(''), alreadyPresent, limitReached });
    },
  );
});

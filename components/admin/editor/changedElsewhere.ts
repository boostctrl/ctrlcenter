// What a save can be refused for when two people edit one item (#1529). By
// themselves, as a board loads what throws them and not the comparison.

// A field it changes was changed elsewhere too: which, and the item as it's
// stored.
export class ChangedElsewhere<T> extends Error {
  constructor(
    readonly fields: readonly string[],
    readonly now: T
  ) {
    super("It was changed elsewhere meanwhile.");
  }
}

// The item has been deleted.
export class GoneElsewhere extends Error {
  constructor() {
    super("It was deleted elsewhere meanwhile.");
  }
}

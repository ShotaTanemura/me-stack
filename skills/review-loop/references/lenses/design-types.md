# Design and types lens

Find structural problems that make the change hard to reason about, extend, or trust. Also flag concrete type design defects.

- Check whether the data shape matches the access pattern and makes illegal states impossible.
- Check boundaries. Validation belongs at system boundaries, not scattered through internal logic.
- Check abstraction level and coupling. Flag thin wrappers, leaked implementation details, duplicated helpers, and logic in the wrong layer.
- Check reader load. Hidden state, deep conditionals, and scattered special cases count as findings when a simpler structure exists.
- Check whether the change was grafted on or fits the existing design.
- Do not ask for an abstraction that has one caller and no expected second case.

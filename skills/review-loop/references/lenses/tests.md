# Tests lens

Find missing or weak tests that leave the change unproven.

- Check whether tests call the code the way its users do and assert observable behavior.
- Check coverage of changed paths, edge cases, failure paths, and regression cases for bug fixes.
- Check assertions. Flag tests that would pass if the implementation returned an empty or undefined result.
- Check integration boundaries and async or delegated work. Flag verification that trusts a self-report instead of the artifact.
- Check whether the test would catch the defect the change claims to fix.
- Report concrete missing cases with the behavior they should pin down.

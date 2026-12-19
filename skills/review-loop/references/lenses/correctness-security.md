# Correctness and security lens

Find defects that make the change wrong or unsafe.

- Trace data and error paths through changed code. Read callers and tests outside the diff when needed to see what the change breaks.
- Check edge cases, missing inputs, boundaries, state, concurrency, and partial failures.
- Check error handling. Flag swallowed errors, wrong fallbacks, retry loops that cannot converge, and guards that hide broken invariants.
- Check security at boundaries. Look for unsanitized input reaching dangerous sinks, missing auth checks, secret exposure, and unsafe file or shell handling.
- Check root cause. Flag workarounds that paper over a bad contract or mask a symptom.
- For every finding, show the concrete path from input or state to the failure.

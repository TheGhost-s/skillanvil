# Safe PR Review Rubric

Check each modified file against these four deterministic gates before approval:

1. **Secrets & Credentials**: Verify no API keys, bearer tokens, private keys, or `.env` files appear in staged diffs.
2. **Debug Artifacts**: Remove stray `console.log`, `debugger`, or commented-out temporary blocks unless intentionally logged.
3. **Error Handling**: Confirm async calls handle rejection cleanly and return actionable error messages without leaking stack internals.
4. **Test Coverage**: Confirm new or modified behavior is covered by an automated test run after the final edit.

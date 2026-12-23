# Advisory exposure — the fork's lock on the dsh 0.3.0-rc.4 line (2026-12-23)

Record for this repo's `dep_decisions.toml` (read by Foundry `tools/dep_audit.py`). Cycle: Foundry
`dep-bump-2612-20261222-f10c`.

## Rows

Foundry `tools.dep_audit --repo dsh-tui` over `package-lock.json` at 0.3.0-rc.4 (252 entries) reports one advisory:

- picomatch 4.0.7 (transitive, no patched release): GHSA-fc5q-39xc-vjpf, a ReDoS through single-branch repeated
  extglobs. Path: dev-only, via vite, vitest, tsdown, tinyglobby and fdir.

The nine 0.2.1-rc.5 rows (undici 8.11.2 ×8, zod 4.4.3) left the lock with the dsh move; their decisions are removed.

## Why it is not exploitable here

1. **GitHub withdrew the advisory** as not a security issue (micromatch/picomatch#235), so the database still lists
   it but no fix will follow.
2. **The lock is the dev/test install.** picomatch is reached only by the build and test tools, whose globs come from
   in-repo config (`tsdown.config.ts`, vitest's defaults); no attacker-supplied pattern reaches it.
3. **The shipped plugin does not carry it.** `lib/` bundles no picomatch.

`not_affected` / `vulnerable_code_cannot_be_controlled_by_adversary`; `review_by` 2027-03-22, or sooner when the
version moves.

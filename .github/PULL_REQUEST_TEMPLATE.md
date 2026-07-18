## Summary

<!-- A concise description of what this PR changes and why. -->

## Changes

-
-

## How to test

<!-- Commands / steps a reviewer can run to verify this. -->

```bash
npm run ci   # typecheck + UI build + engine smoke + MCP e2e
```

## Checklist

- [ ] `npm run ci` passes locally
- [ ] Added/updated tests (`scripts/smoke.ts` for engine logic, `scripts/mcp-check.ts` for server behavior)
- [ ] Updated docs (README / semantic.yaml example) if behavior changed
- [ ] No secrets committed; new config reads from env vars
- [ ] Security-relevant changes (permissions, masking, SQL compilation) are covered by a smoke-test assertion
- [ ] Noted any breaking changes below

## Breaking changes

<!-- None, or describe the migration. -->

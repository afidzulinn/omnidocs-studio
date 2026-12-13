# Contributing to OmniDocs Studio

Thank you for your interest in contributing to **OmniDocs Studio**! We welcome bug reports, documentation improvements, formula implementations, editor enhancements, and new clean-room plugins.

---

## Clean-Room Licensing Policy *(Mandatory)*

OmniDocs Studio is licensed under the permissive **MIT License**. To keep the repository safe for both open-source and commercial SaaS adoption:
- **Never copy or adapt source code** from AGPL, GPL, or proprietary office suites.
- All contributions must be original clean-room implementations or built strictly on permissive dependencies (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`).

---

## Development Setup

### Prerequisites
- **Node.js `24+`** (provides built-in `node:sqlite`)
- **npm `10+`**

### Local Workflow
```bash
# 1. Install dependencies
npm install
npm --prefix server install
npm --prefix client install

# 2. Start dev servers (API :4000 + Vite :5173)
npm run dev
```

---

## Verification Checklist Before Opening a PR

All pull requests must pass the complete automated verification suite locally:

```bash
# 1. Full TypeScript & Vite production build (zero errors, zero chunk warnings)
npm run build

# 2. Server unit/integration tests + Client Vitest formula tests
npm test

# 3. Full 7-Pillar + Enterprise + Multi-Tenant E2E smoke test
node server/src/e2e.smoke.mjs
```

---

## Pull Request Guidelines

1. Keep PRs focused on a single feature, bug fix, or documentation improvement.
2. Add or update unit/integration tests in `server/src/security-collab.test.ts`, `server/src/converters/converters.test.ts`, or `client/src/**/*.test.ts` for any behavior change.
3. Update relevant guides under `docs/` if you add or modify an API endpoint, environment variable, or editor capability.
4. Use clear, conventional commit messages (e.g., `feat(spreadsheet): add XIRR formula`, `fix(auth): enforce tenant header on webhook dispatch`).

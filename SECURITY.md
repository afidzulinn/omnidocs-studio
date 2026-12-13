# Security Policy

OmniDocs Studio takes the security of self-hosted document workspaces and multi-tenant SaaS deployments seriously.

## Supported Versions

| Version | Supported | Notes |
|---|---|---|
| `2.2.x` | ✅ Active | Full security patches, Multi-Tenant isolation & Scoped Embed JWTs |
| `2.0.x` – `2.1.x` | ⚠️ Upgrade recommended | Upgrade to `2.2.x` for `tenant_id` isolation & sandboxed plugin runtime |
| `< 2.0.0` | ❌ Unsupported | Legacy file-based prototype |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub Issues.**

Instead, please report them responsibly via one of the following private channels:
1. **GitHub Security Advisories** *(preferred)*: Navigate to the repository's **Security → Advisories → Report a vulnerability** page.
2. **Direct Maintainer Contact**: Include a clear description, affected endpoints/files, reproduction steps, and potential impact.

### Response SLA
- **Acknowledgment**: Within **48 hours** of report receipt.
- **Triage & Severity Assessment**: Within **5 business days**.
- **Patch & Coordinated Disclosure**: Critical and high-severity vulnerabilities are prioritized for immediate patch releases.

---

## Security Architecture Highlights

- **Credential Storage**: Passwords are hashed using Node.js `crypto.scrypt` with a 16-byte per-user random salt and verified using constant-time `crypto.timingSafeEqual`.
- **Token & Key Isolation**:
  - User sessions use standard `HS256` JWTs pinned to the user's `tenant_id`.
  - SaaS embeds use single-document **Scoped Embed JWTs** (`POST /api/integration/embed-token`) that enforce `mode: "view"` read-only restrictions on both REST endpoints and WebSocket CRDT frames.
  - Programmatic API keys (`ods_live_...`) enforce per-key scopes and reject revoked tokens immediately with `401`.
- **Multi-Tenant & Room RBAC**: Cross-tenant document reads/writes are blocked at the server middleware layer (`403 Cross-tenant access denied`), complemented by 4-tier Room RBAC (`admin`, `editor`, `filler`, `viewer`).
- **Guest Isolation**: Public share rooms and guest form links (`/api/public/forms/:id`) strip existing submissions and never expose private workspace files.
- **Plugin Sandboxing**: Third-party plugin UIs run inside `<iframe sandbox="allow-scripts">` with zero access to cookies, `localStorage`, session tokens, or host DOM.
- **Abuse Protection & Auditing**: Sliding/fixed-window rate limiting on `/api/*` (`429 Too Many Requests`), persistent per-tenant SQLite **Security Audit Trail**, and **SHA-256 PDF Digital Verification Seals**.

---

## Production Hardening Checklist

Before exposing OmniDocs Studio to the internet:
- [ ] Set a strong, randomly generated `OMNIDOCS_JWT_SECRET` (at least 32 bytes / 64 hex chars).
- [ ] Set a dedicated `OMNIDOCS_SIGNING_KEY` for PDF digital seals.
- [ ] Rotate or delete default demo accounts (`owner@omnidocs.local`, `reviewer@omnidocs.local`, `guest@client.local`, `viewer@omnidocs.local`).
- [ ] Serve exclusively over **HTTPS / WSS** behind Nginx, Caddy, or a cloud load balancer (see [docs/security-and-deployment.md](./docs/security-and-deployment.md)).
- [ ] Configure S3/MinIO object storage (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`) and automated backups for `omnidocs.sqlite`.

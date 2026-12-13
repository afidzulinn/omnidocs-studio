# Mini SaaS Host Demo (Multi-Tenant Embed + Webhook Sync)

This zero-dependency demo shows a real external SaaS application embedding **OmniDocs Studio** with per-tenant isolation (`X-Tenant-ID`), signed Embed JWTs (`edit` & `view` modes), and automatic webhook save synchronization.

## How to Run

1. Start OmniDocs Studio on port `4000`:
   ```bash
   npm run build && npm start
   ```
2. In a second terminal, launch the Mini SaaS Host on port `5050`:
   ```bash
   node examples/saas-host-demo/server.mjs
   ```
3. Open `http://127.0.0.1:5050` in your browser:
   - Switch between **Acme Corporation (`acme-corp`)** and **Nusantara Tech (`nusantara-tech`)** — documents are strictly isolated per tenant.
   - Create a `.docx`, `.xlsx`, `.pptx`, or `.pdf`, open it in **Edit Mode** or **View-Only Mode**, save changes, and watch the synced PDF appear in `examples/saas-host-demo/synced-files/`.

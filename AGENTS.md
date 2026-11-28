# OpenPlan Studio

Build an independent, open-source desktop drawing review application. Preserve original PDFs and distinguish editable projects from flattened exports. Never claim Revu feature parity without corresponding implementation and verified coverage.

- PDF geometry is stored in PDF user-space coordinates. Page viewport transforms own display conversion. Scale and measurement semantics belong to `src/model.ts`.
- The shared markup renderer owns appearance in both the workspace and export. Fix producing representations before downstream workarounds.
- Keep Electron renderer isolation and sandboxing enabled. Native code owns dialogs and writes; the renderer must not receive arbitrary filesystem authority.
- Preserve document bytes, markup identity, layers, units, and source page associations across save/reopen and page operations.
- Add tests for meaningful behavior at public UI or owning boundaries. Use numeric tolerances for floating-point measurements.
- Run `npm run build`, `npm test`, and relevant Playwright tests. Run `node scripts/desktop-smoke.mjs` for desktop changes. Package on each target OS before claiming it verified.
- Keep dependencies pinned and license notices intact. Use native code and original assets; do not copy proprietary implementation or branding.
- Keep feature plans and task lists in GitHub issues. README describes implemented behavior and limitations.

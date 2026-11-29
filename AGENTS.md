# OpenPlan Studio

Build an independent, open-source desktop drawing review application. Preserve original PDFs and distinguish editable projects from flattened exports. Never claim Revu feature parity without corresponding implementation and verified coverage.

- PDF geometry is stored in PDF user-space coordinates. Page viewport transforms own display conversion. Scale and measurement semantics belong to `src/model.ts`.
- The shared markup renderer owns appearance in both the workspace and export. Fix producing representations before downstream workarounds.
- Each document session owns its project, original files, PDF resources, undo history and view state. The workspace owns document commands, aggregate close protection and shared tool libraries. Only the active editor may subscribe to project edit/clipboard events; the read-only review workspace borrows session resources and routes native text edits only to its focused inputs. Review never owns PDF disposal or changes projects; retain failed PDF cleanup ownership for retry.
- Comparison alignment uses physical paper points with a top-left origin after crop, rotation and PDF UserUnit. One geometry owner maps those positions to both preview and exported PDF coordinates. Keep raster resolution explicit, retain separate PDF layer identity, and never transfer source measurement calibration through an affine comparison implicitly.
- Keep Electron renderer isolation and sandboxing enabled. Native code owns dialogs and writes; the renderer must not receive arbitrary filesystem authority.
- Preserve document bytes, markup identity, layers, units, and source page associations across save/reopen and page operations. Project format 11 maps working pages through `pageSources` to immutable original files; repeated sheets must not create fake originals or share mutable markup/group/scale identities. Interpret older contiguous ranges only at the project migration boundary. Sheet revisions retain predecessors and record lineage; navigation resolves excluded predecessors to included revisions through the shared model owner.
- Add tests for meaningful behavior at public UI or owning boundaries. Use numeric tolerances for floating-point measurements.
- Run `npm run build`, `npm test`, and relevant Playwright tests. Run `node scripts/desktop-smoke.mjs` for desktop changes. Package on each target OS before claiming it verified.
- Keep the explicit Windows NSIS GUID stable across releases; installer identity and registry checks read the same configuration.
- Keep dependencies pinned and license notices intact. Use native code and original assets; do not copy proprietary implementation or branding.
- Keep feature plans and task lists in GitHub issues. README describes implemented behavior and limitations.

- Keep the latest intended source committed and pushed to the public GitHub repository under Apache-2.0. Exclude credentials, customer data, generated outputs and unrelated proprietary code. Report unfinished work and actual verification status honestly.
- Use the existing checkout and work on a branch. Generated build/test files belong in the external temporary paths provided by `scripts/artifacts.cjs`; clean owned outputs after use. Put new source and tests in their feature folder, and update existing documentation or GitHub issues instead of creating per-task reports. Do not delete pre-existing user files without explicit item-level permission.

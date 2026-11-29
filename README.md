# OpenPlan Studio

An open-source, local-first desktop workspace for reviewing PDF drawings, marking up plans, and taking calibrated measurements. Built for macOS, Windows, and Linux with Electron, React, TypeScript, PDF.js, and pdf-lib.

**Early alpha. This is a working foundation, not complete Bluebeam Revu feature parity.** OpenPlan Studio is an independent project and is not affiliated with Bluebeam, Inc.

[Download the desktop alpha](https://github.com/ExJtac/openplan-studio/releases) for macOS Apple Silicon, Windows x64, or Linux x64. Each release lists its verified build and included features; `main` continues development toward broader feature coverage.

## Run locally

Use Node.js 22.22.2 (see `.nvmrc`) and npm:

```sh
npm ci
npm run desktop
```

For browser-based development, run `npm run dev` and open the local URL printed by Vite (port 5187). The desktop application loads bundled assets and does not need a development server or internet access.

## Current features

- Local PDF opening, real page thumbnails, sheet navigation, zoom, fit, rotation, and text search.
- Native rectilinear PDF viewport import/export with source-order selection, independent X/Y units and preservation of unsupported viewport entries (added in v0.6.0-alpha.1).
- Native PDF bookmark hierarchy with expand/collapse and navigation to included target sheets (added in v0.3.0-alpha.3).
- Lines, arrows, rectangles, ellipses, revision clouds, freehand pen, highlights, and text labels. Drawing polygons and paths are also available.
- Multi-markup selection, batch movement/properties/deletion, alignment/distribution and calibrated system clipboard transfer between sheets and documents (added in v0.7.0-alpha.1).
- Persistent nested markup groups with group/ungroup, renaming, rigid movement/alignment, individual-member editing and independent copies (added in v0.7.0-alpha.2).
- Reusable tool libraries with named sets, saved drawings and appearance presets, recent tools, numeric shortcuts, repeat placement, baseline scale matching and portable JSON import/export (added in v0.8.0-alpha.1).
- Length, polyline, area, perimeter, angle, count, and volume measurements.
- Page and named rectangular region scales, independent horizontal/vertical calibration, fixed per-measurement calibrations, and feet, inches, meters, and millimeters (added in v0.5.0-alpha.1).
- Markup colors, line weights, subjects, comments, authors, review statuses, and layers. Imported styles can retain fill, opacity, and dash patterns.
- Markup register with filtering, CSV export, direct dragging, vertex resizing, duplication, deletion, undo, and redo.
- Quantity summaries grouped by measurement type, layer, and units, with CSV export and explicit missing-scale exclusions (added in v0.2.0-alpha.1).
- Editable `.ops` project archives containing the original PDF and versioned markup data.
- Separate PDF exports with either flattened visible markups or standard editable PDF annotation objects (annotation mode added in v0.2.0-alpha.1).
- Reopening unchanged OpenPlan annotation exports as editable markups, and explicit conversion of supported native PDF lines, shapes, paths, and single-stroke ink. Unsupported objects remain in the source PDF (added in v0.2.0-alpha.1).
- Sheet reordering, exclusion/restoration, selected-sheet extraction, and insertion of multiple PDFs after the current sheet (added in v0.3.0-alpha.2).
- Archived original PDFs with verified digests, original-file downloads, and undo/redo across PDF insertion (added in v0.3.0-alpha.2).
- Non-destructive sheet cropping with drag selection, paper-margin controls, source-crop restoration and undo/redo (added in v0.4.0-alpha.1).
- Isolated, sandboxed desktop renderer; narrow native Save As bridge; unsaved-change prompts.

### First review

1. Open a PDF or choose **Open sample drawing**.
2. Set the page scale or choose **Calibrate two points** and drag across a known dimension.
3. Select a markup tool and draw. For polygons, paths, area, perimeter, polyline, and volume, click vertices and press Enter or **Finish markup**. Angle finishes after three points.
4. Select a markup on the drawing or in the register to edit its properties. Set text in **Label / comment** before placing a text markup.
5. Save an editable `.ops` project. Export a marked PDF or CSV register when needed.

Escape cancels the active drawing. Delete removes a selected markup. Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes, and Ctrl/Cmd+S saves a project.

## File behavior and limitations

Opening or marking a drawing does not modify the original file. `.ops` files are ZIP archives with `document.pdf` and versioned `project.json`. In single-source projects, `document.pdf` is the original PDF. Combined projects store the working PDF there and retain each unchanged original under `sources/<id>.pdf`. The manifest records source page ranges and SHA-256 digests; missing or changed source files are rejected on reopening. Use **Source files** to download original PDFs. The development branch writes project format 7 and migrates formats 1–6 on opening; older app versions reject newer formats instead of dropping their data. Released v0.5 uses format 6; v0.4 uses format 5; v0.3.0-alpha.2 and alpha.3 use format 4; v0.2 uses format 2. Undo history is session-only and is not stored in the project.

Choose **Flattened** or **Editable annotations** beside Export PDF. Flattened exports paint visible OpenPlan markups into transparent image overlays. Annotation exports contain standard PDF geometry, comments and appearance streams, plus bound OpenPlan data for editing on reopen. Annotation appearances currently use raster images; other editors may regenerate their appearance differently. Highlights are rectangular Square annotations, and count marks are Stamps. Hidden OpenPlan layers remain in `.ops` projects and CSV registers but are omitted from PDF exports.

Unchanged OpenPlan annotation exports reopen as editable markups. If another editor changes an annotation's PDF fields or appearance, its private OpenPlan data is not reused. The annotation remains in the original PDF. Use **Convert supported markups** in the Sheets sidebar to explicitly convert supported native lines, open arrows, squares, circles, polygons, polylines and single-stroke ink. Conversion reads standard geometry and style fields; custom appearances can change. It retains the original PDF bytes, supports undo/redo, and preserves unsupported annotations. Linked reply threads, native optional-content layers, rich text, external/3D annotation data, custom review states, complex line endings on ordinary shapes, free text from other editors, and multi-stroke ink are not yet converted. The sidebar reports retained objects and incomplete inventory.

Native rectilinear line and polyline measurements can be explicitly converted with fixed calibration from their PDF measurement dictionaries (added in v0.6.0-alpha.2). Independent X/Y factors, mixed physical units, PDF UserUnit and rotated sheets retain their measured quantities; a containing viewport or current page scale does not replace an annotation's own scale. Closed measured polylines become perimeters. For polygon dimensions, **Closed polygon measurements** defaults to keeping them in the source; explicitly choose **Convert as area** or **Convert as perimeter** when that matches the original quantity. Crossing, repeated and degenerate area boundaries remain in the PDF. Cutouts, vendor-specific volumes and arbitrary quantity expressions are not inferred.

Conversion shows recalculated decimal quantities and uses OpenPlan's caption and plain-line appearance, including for native leader lines and arrow endings. The original caption is retained as a comment and the complete original PDF remains in the project. Dimensions without an explicit measurement dictionary become uncalibrated measurements; assign their scale before using quantities. Malformed, geographic and otherwise unsupported measurement dictionaries remain native. Imported calibrations survive save/reopen and page-scale edits; use **Recalculate selected measurement** to deliberately replace one. Third-party editing and appearance regeneration remain unqualified.


Use **Organize sheets** to reorder sheets, exclude or restore them, or extract selected sheets to a separate PDF using the chosen export mode. Excluded sheets retain their source pages, markups and scales in `.ops` projects. They are omitted from the working register, quantities, search and PDF page list. Sheet operations support undo/redo; page numbers in the register and CSV follow the working order. Export preserves retained page references and page labels, disables recognized destinations to excluded sheets, and reports unresolved native destinations. Document-level data, including form fields, attachments and unreferenced PDF objects, can remain in exports: extraction and exclusion are not redaction or data sanitization. Page duplication and batch operations remain unfinished.

Use **Crop current sheet** in the Sheets sidebar to drag a visible boundary or enter margins in paper inches or millimeters. Margins follow the displayed page orientation, including rotation and PDF UserUnit. **Restore source crop** returns to the original PDF boundary; **Use full sheet** exposes the full media box. Apply commits one undoable change, and Cancel leaves the document unchanged. Crop settings follow source sheets through project reopening, reordering and insertion. Cropping does not redact or delete source content. All markups and quantities remain in the project, including those outside the visible crop. Editable annotation exports retain those objects; flattened exports paint only the visible markup area. Batch cropping and editing other PDF page boxes are not implemented yet.

Use **Insert PDFs** to select one or more PDFs and review the prepared insertion. Pages are inserted after the current sheet in the chosen file order, and the whole insertion supports undo/redo. Original document page references stay stable. Incoming native links and bookmarks use copied page references; incoming named destinations are resolved within their own document. Native AcroForm fields are grouped by source to prevent field-name collisions, with form font resources kept distinct. Default native layer on/off states are carried across. This preserves form data for PDF export; form editing inside OpenPlan is not implemented yet.

The insertion review reports actual limitations found in the incoming files. XFA data, document-level attachments, startup actions, document scripts and alternate layer configurations are retained in original PDFs rather than fully merged. Form calculations may need adjustment for new field names. Complete accessibility tagging is not merged: donor structure indices are removed to avoid collisions, and combined tagged documents are marked as needing review. Copied signatures do not authenticate the combined document. Keep the originals for features that have not been qualified.

In Select mode, Shift/Ctrl/Command-click markups or register rows to add/remove them from the selection. Drag an empty part of the sheet to enclose markup vertices; use a modifier to add the enclosed markups. Selection stays on the current sheet and excludes hidden layers. Drag any selected markup to move the selection as one undoable edit. Escape cancels an active move or selection box. Vertex handles are shown for single selections.

The selection toolbar supports **Select sheet markups**, **Copy**, **Cut**, **Paste**, duplication, deletion, six alignment directions and equal-center distribution. Alignment uses markup vertex bounds in the displayed sheet orientation. The multiple-selection panel applies color, line weight, status, subject and layer changes to all selected markups; individual measurement calibrations remain fixed. Collective resizing and arbitrary markup rotation are not implemented yet.

Copy/Cut writes an OpenPlan markup payload to the system clipboard. Cut removes markups only after that write succeeds. Paste creates new identities centered on the destination sheet at the original paper size, preserving relative geometry and physical measurement values through crop offsets, page rotation and PDF UserUnit. Pasted measurements retain fixed imported calibration, including an explicit missing scale when the source is uncalibrated; destination page scales do not replace it. This supports separate OpenPlan documents and instances. It does not paste arbitrary images/text from other programs. The browser development preview requires clipboard permission. Ctrl/Command+A selects visible sheet markups; C/X/V copy/cut/paste, D duplicates, and Delete removes the selection. Text fields keep their normal keyboard editing.

Measurements depend on the supplied scale and source drawing. Verify a known dimension before relying on quantities. Use **Add scale region** to drag a rectangle, name it and set its scale. Automatic assignment uses a region only when a measurement lies within one region and touches no other region. Crossing boundaries or overlapping regions leave the quantity unresolved; choose a source in **Measurement scale** and use **Recalculate selected measurement** to resolve it explicitly. Region highlights are workspace guides and are not printed. Volume uses polygon area times the entered depth, stored in meters so changing display units preserves physical depth. Area uses a simple polygon without holes; self-intersecting boundaries are not supported.

New measurements capture the calibration used when drawn. Moving, resizing or duplicating a measurement retains that calibration; resizing changes the quantity according to the retained scale. Changing a page or region scale keeps existing quantities unless its recalculation checkbox is selected. The page checkbox updates measurements assigned to the page default; the region checkbox updates measurements assigned to that region and those inside or crossing it. Deleting a region retains existing measurement calibrations. Select a measurement to change its display units or recalculate it using the currently chosen source. Unresolved quantities are excluded from totals with an explicit reason in the quantity CSV. Older projects without calibration snapshots retain their page-linked behavior until a scale edit freezes or recalculates them.

Separate horizontal and vertical ratios follow the currently displayed sheet. Axis calibration uses the selected points' separation along the chosen displayed axis, retains the other axis and stores both in canonical PDF coordinates. Page rotation does not reinterpret existing calibrations. Length, area, perimeter, volume and angles use both axis factors; angles without a scale use the raw drawing geometry. Volume depth has its own input units. Use **Scale presets** in the scale dialog for architectural, engineering and metric ratios, or save the current ratios as a named preset. Custom presets persist locally across projects; they are not included in `.ops` archives. Deleting a preset does not change existing drawing scales.

For page scales, expand **Apply to other sheets** and select included sheets. Assignment uses the same physical ratio along each sheet's displayed axes, accounting for its own rotation and PDF UserUnit. Excluded sheets and region scales are unchanged. The whole batch is one undoable edit, and existing measurements remain fixed unless recalculation is selected.

Use **Redraw boundary** on a region to draw its new rectangle, then review and apply or cancel in the scale editor. The region retains its identity and existing measurements retain their calibration. Boundary redraw, preset libraries and batch scale assignment were added in v0.5.0-alpha.2. Direct manipulation of region corner handles is not implemented yet.

**Persistent groups:** Select two or more markups or existing groups, enter a name and choose **Group selection**. Clicking any member selects the outer group; groups move and align as rigid units. **Ungroup selection** removes one nesting level, and **Rename group** changes the selected outer group's name. Enable **Select group members** to edit individual geometry or properties. A group with a hidden member cannot be selected as a whole until all its layers are visible. Enclosure selection must contain every member. Deleting members removes groups that no longer have two direct children. Each change supports undo/redo.

Groups survive `.ops` save/reopen and unchanged editable PDF export/reopen in OpenPlan. Copy/paste, duplication and repeated PDF insertion create independent group identities. Exporting only visible members retains meaningful subgroups and removes empty/single-child groups. Group relationships use bound OpenPlan metadata; native grouping interoperability with other PDF applications is not implemented. Flattened PDF exports retain appearance, not editable group relationships. Old projects (formats 1–7) are migrated on opening; older OpenPlan releases cannot open format 8 projects.

**Reusable tool libraries:** Open **Tools**, select one or more markups and enter a name, then choose **Save selection as tool**. Single ungrouped markups default to **Appearance preset**: draw fresh geometry with saved color, line/fill, opacity, dash, subject, layer and depth properties. New text, author and review status use the current drawing workflow, and measurements use the destination calibration. **Saved drawing** preserves the collection's geometry, text, group structure, styles and recorded measurement quantities. Groups and collections use drawing mode. Click a saved tool and then the drawing to place it. **Repeat placement** stays active until Escape or another tool is selected; uncheck it to place once. Keys 1–9 activate the first set's corresponding tools outside text fields and dialogs.

Sets can be created, renamed and deleted. Tools can be renamed, copied between sets, deleted and reordered. **Use page scale** or **Use selection scale** captures the set's baseline, including independent displayed axes. **Match drawing scale** resizes saved geometry once at placement to the destination scale; recorded measurement quantities remain fixed through the corresponding calibration adjustment. Missing, overlapping or crossing scales require an explicit page/region choice or disabling scale matching. Appearance presets always use newly drawn geometry and destination calibration. Original-paper-size drawing tools may extend outside a smaller destination sheet.

Libraries are stored on the current device, separately from `.ops` projects. **Export library** or **Export set** writes an `.optools.json` file; **Import library** adds independent sets/tools without replacing existing ones. Invalid imports do not modify the library. Unreadable stored data can be downloaded for recovery or backed up before reset; failed storage writes leave the displayed library unchanged. Recent tools retain the latest 20 placements during the current application session and can be saved permanently to a set. Recent history clears when the application is reloaded or closed. Revu `.btx` libraries, drag reordering, configurable recent limits, tool legends, custom actions and placement previews are not implemented yet.

Project format 8 stores editable scale regions, individual measurement calibrations, native viewport source bindings and per-page selection rules. Native annotation export writes independent X/Y measurement factors and dimension intents for length, polyline, perimeter and area. Perimeters use explicitly closed measured polylines so their distance intent remains distinguishable from polygon area. It includes version 3 bound OpenPlan metadata for every exported markup. Unchanged exports reopen with each calibration intact, including mixed scales on the same page; older version 1 and 2 metadata is migrated.

Native rectilinear PDF viewports (`VP`) are imported as editable regions. Under **Automatic region rule → PDF order and first point**, the last viewport containing the first measurement point supplies the calibration, even if the measurement crosses its boundary. Imported PDFs initially use that native rule. **Require one region** selects OpenPlan's stricter overlap/boundary checking; changing the rule does not recalculate existing measurements. Region edits retain their place in the viewport order.

Both PDF export modes include viewport definitions and page defaults. Unchanged native measurement dictionaries retain their original unit formatting and extra properties; edited scales are written using supported decimal display units. Common metric/imperial and compound units are converted to physical distances, with display normalization reported. OpenPlan's selection rule, region IDs and exact display calibration are retained in metadata bound to the public viewport array. If another editor changes the array, stale metadata is ignored and the native definitions are read again. Other PDF viewers use the PDF first-point/order rule; exports report this difference for strict OpenPlan regions. Third-party application recalculation remains unqualified.

Unsupported viewport entries, including geographic systems, remain in the source and exported PDF. An unsupported viewport that would determine the scale produces an unresolved quantity; choose a scale explicitly to measure there. Unknown bounds are not assumed to be outside a measurement. Malformed viewport collections can be saved in projects but must be repaired before exporting the affected sheet. Source bindings are checked against the original working PDF, and region IDs and bindings follow PDF insertion and page reordering.

Text search searches embedded PDF text; it does not perform OCR. Password entry, form editing, signatures, redaction, page duplication, multi-document tabs, comparison/overlay, broader tool-chest interoperability, batch workflows, OCR, 3D/CAD integrations, and shared collaboration are not yet implemented. See the [feature coverage tracking issue](https://github.com/ExJtac/openplan-studio/issues/1) for further work.

The **Bookmarks** sidebar reads the PDF's existing hierarchy and opens local target sheets. Targets follow source-page identity through sheet reordering, exclusion/restoration and insertion. Excluded sheets and unsupported or unresolved actions are labeled unavailable. Malformed or cyclic branches are reported. External files, URLs, scripts and additional actions are not executed. Bookmark authoring and exact destination zoom/position are not implemented yet; this initial navigation selects the sheet.

Large pages use a bounded canvas resolution (16 million pixels); project archives and document data currently reside in memory. This alpha is not yet qualified for large production drawing sets. Desktop installers are unsigned; a signed and notarized distribution pipeline is not configured.

## Development and validation

```sh
npm run build         # TypeScript check and production bundle
npm test              # Geometry, calibration, and archive boundary regressions
npx playwright install chromium
npm run test:e2e      # Real UI review/save/reopen/export workflows
node scripts/desktop-smoke.mjs  # Requires a build; runs actual Electron shell
npm run package -- --publish never
node scripts/packaged-smoke.mjs # Tests the executable produced by packaging
```

On Linux, the desktop smoke check needs a display (for example `xvfb-run -a node scripts/desktop-smoke.mjs`). GitHub Actions builds and tests on all three desktop operating systems and retains installer artifacts. An OS target in the configuration does not establish a verified release: use the result of the matching CI job.

To publish an alpha, run **Publish verified desktop alpha** in GitHub Actions with a successful **Verify and package** run ID. Publication requires passing packaged-app checks on all three systems and uses that run's exact commit and artifacts. It verifies artifact archive digests, expected filenames and every uploaded release asset digest before publishing the draft. Existing published assets are never replaced. Installer execution, signing and notarization remain separate qualification work.

`src/model.ts` owns persisted markup geometry, coordinate/calibration transforms and measurement semantics. `src/markup-groups.ts` owns nested membership, group selection, validation and identity remapping. `src/tool-library.ts` owns portable tool-set contracts, persistence, appearance presets and calibrated placement; saved drawings and clipboard paste share paper-coordinate capture/placement in `src/markup-editing.ts`. That module also owns validated batch edits, clipboard payloads, duplication and alignment; single and multiple edits share that path. `src/project.ts` owns versioned project serialization, original source archives and document snapshots. `src/pdf-combine.ts` owns PDF insertion; destination parsing and form resource rewriting have shared format-aware owners. `src/pdf.tsx` owns PDF loading and export orchestration. `src/page-crop.ts` owns crop geometry validation; `src/rendering-source.ts` composes crop and annotation projections for the workspace. `src/pdf-viewports.ts` owns native viewport parsing, source binding and export; `src/pdf-measure.ts` owns shared measurement dictionary conversions. Annotation inventory, source binding, explicit native conversion and export live in the corresponding `src/annotation-*` and `src/native-import.ts` modules. `src/MarkupShape.tsx` is shared by the display and PDF export so appearance logic has one owner. The desktop process owns native file dialogs and disk writes; PDF parsing happens in the sandboxed renderer/worker.

## Contributing and license

Contributions are welcome. Keep feature claims tied to tested behavior, add regression coverage at the owning boundary, preserve original document bytes, and document export limitations. Do not copy proprietary implementation code, branding, or bundled assets. Submit focused pull requests with the behavior change and validation performed.

Licensed under [Apache-2.0](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled dependencies and font attribution.

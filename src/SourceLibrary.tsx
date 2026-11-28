import type { Project } from "./model";
export default function SourceLibrary({
  project,
  pageCount,
  busy,
  onClose,
  onDownload,
}: {
  project: Project;
  pageCount: number;
  busy: boolean;
  onClose: () => void;
  onDownload: (id: string) => void;
}) {
  const sources = project.sourceDocuments ?? [
    { id: "original", name: project.name, pageCount, pageStart: 0 },
  ];
  return (
    <div className="modal-backdrop">
      <section
        className="modal source-library"
        role="dialog"
        aria-modal="true"
        aria-label="Original source files"
      >
        <div className="modal-heading">
          <h2>Original source files</h2>
          <button
            disabled={busy}
            onClick={onClose}
            aria-label="Close source files"
          >
            ×
          </button>
        </div>
        <p>
          Download the original bytes of each PDF. These copies include the
          source's original content and document features, before OpenPlan
          edits.
        </p>
        <div className="source-file-list">
          {sources.map((source) => (
            <div className="source-file-row" key={source.id}>
              <div>
                <b>{source.name}</b>
                <small>{source.pageCount} pages</small>
              </div>
              <button disabled={busy} onClick={() => onDownload(source.id)}>
                Download original
              </button>
            </div>
          ))}
        </div>
        <button disabled={busy} onClick={onClose}>
          Done
        </button>
      </section>
    </div>
  );
}

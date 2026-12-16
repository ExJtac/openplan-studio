import type { PDFDocumentProxy } from "pdfjs-dist";

// PDF.js shares a worker between the sheet and its previews. Start one
// thumbnail at a time, only when foreground requests have settled.
const queues = new WeakMap<PDFDocumentProxy, PreviewQueue>();
class PreviewQueue {
  private foreground = 0;
  private running = false;
  private pending = new Set<() => Promise<void>>();

  hold() {
    this.foreground++;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.foreground--;
      this.pump();
    };
  }

  enqueue(job: () => Promise<void>) {
    this.pending.add(job);
    this.pump();
    return () => {
      this.pending.delete(job);
    };
  }

  private pump() {
    if (this.foreground || this.running || !this.pending.size) return;
    this.running = true;
    // Yield to input and allow a new active sheet to claim priority.
    requestAnimationFrame(async () => {
      try {
        const job = this.pending.values().next().value;
        if (job && !this.foreground) {
          this.pending.delete(job);
          await job();
        }
      } finally {
        this.running = false;
        this.pump();
      }
    });
  }
}

export function previewQueue(doc: PDFDocumentProxy) {
  let queue = queues.get(doc);
  if (!queue) queues.set(doc, (queue = new PreviewQueue()));
  return queue;
}

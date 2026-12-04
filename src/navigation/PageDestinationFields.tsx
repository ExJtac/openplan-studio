import { useState } from "react";
import { pageNumber, type Project } from "../model";
import type {
  DestinationView,
  NavigationTarget,
  PageDestination,
} from "./targets";

function values(view: DestinationView | null) {
  return Object.fromEntries(
    Object.entries(view ?? {})
      .filter(([key]) => key !== "kind")
      .map(([key, value]) => [key, value === null ? "" : String(value)]),
  );
}

export function usePageDestination(
  initialTarget: Extract<NavigationTarget, { kind: "page" }>,
) {
  const [targetPage, setTargetPage] = useState(initialTarget.page);
  const [viewKind, setViewKind] = useState<DestinationView["kind"]>(
    initialTarget.view?.kind ?? "Fit",
  );
  const [operands, setOperands] = useState<Record<string, string>>(
    values(initialTarget.view),
  );
  const fields =
    viewKind === "XYZ"
      ? ["left", "top", "zoom"]
      : viewKind === "FitH" || viewKind === "FitBH"
        ? ["top"]
        : viewKind === "FitV" || viewKind === "FitBV"
          ? ["left"]
          : viewKind === "FitR"
            ? ["left", "bottom", "right", "top"]
            : [];

  function getTarget(): PageDestination {
    const coordinates = Object.fromEntries(
      fields.map((field) => {
        const raw = operands[field]?.trim() ?? "";
        if (!raw && viewKind === "FitR")
          throw new Error("Enter every rectangle edge.");
        return [field, raw === "" ? null : Number(raw)];
      }),
    );

    return {
      kind: "page",
      page: targetPage,
      view: { kind: viewKind, ...coordinates } as DestinationView,
    };
  }
  function useCaptured(captured: PageDestination) {
    setTargetPage(captured.page);
    setViewKind(captured.view.kind);
    setOperands(values(captured.view));
  }
  return {
    targetPage,
    setTargetPage,
    viewKind,
    setViewKind,
    operands,
    setOperands,
    fields,
    getTarget,
    useCaptured,
  };
}

export function PageDestinationFields({
  draft,
  pages,
  project,
  captured,
}: {
  draft: ReturnType<typeof usePageDestination>;
  pages: number[];
  project: Project;
  captured: PageDestination;
}) {
  const {
    targetPage,
    setTargetPage,
    viewKind,
    setViewKind,
    operands,
    setOperands,
    fields,
  } = draft;
  return (
    <>
      <div className="navigation-fields">
        <label>
          Destination sheet
          <select
            value={targetPage}
            onChange={(e) => setTargetPage(Number(e.target.value))}
          >
            {!pages.includes(targetPage) && (
              <option value={targetPage}>
                Excluded sheet — choose another
              </option>
            )}
            {pages.map((p) => (
              <option key={p} value={p}>
                Sheet {pageNumber(project, p)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Destination view
          <select
            value={viewKind}
            onChange={(e) =>
              setViewKind(e.target.value as DestinationView["kind"])
            }
          >
            {[
              "XYZ",
              "Fit",
              "FitB",
              "FitH",
              "FitBH",
              "FitV",
              "FitBV",
              "FitR",
            ].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        type="button"
        onClick={() => {
          draft.useCaptured(captured);
        }}
      >
        Use captured view
      </button>
      <div className="navigation-fields">
        {fields.map((field) => (
          <label key={field}>
            Destination {field}
            <input
              type="number"
              step="any"
              value={operands[field] ?? ""}
              onChange={(e) =>
                setOperands({ ...operands, [field]: e.target.value })
              }
            />
          </label>
        ))}
      </div>
      <small>
        Coordinates use PDF user space. XYZ zoom is a factor (2 = 200%). Blank
        XYZ, width, and height operands keep the current value.
      </small>
    </>
  );
}

export function describeTarget(project: Project, target: NavigationTarget) {
  return target.kind === "page"
    ? `Sheet ${pageNumber(project, target.page)} · ${target.view?.kind ?? "page only"}`
    : target.kind === "group"
      ? "Bookmark group"
      : target.kind === "uri"
        ? target.url
        : target.reason;
}

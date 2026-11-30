import { useId } from "react";
import type { PageViewport } from "pdfjs-dist";
import { createRevisionPageResolver, pageNumber, type Project } from "../model";
import { type PageLink, type NavigationTarget } from "./targets";

export default function LinkLayer({
  links,
  project,
  view,
  onNavigate,
}: {
  links: PageLink[];
  project: Project;
  view: PageViewport;
  onNavigate: (target: NavigationTarget) => void;
}) {
  const resolve = createRevisionPageResolver(project);
  const clip = useId();
  return (
    <g aria-label="PDF drawing links" clipPath={`url(#${clip})`}>
      <defs>
        <clipPath id={clip}>
          <rect width={view.width} height={view.height} />
        </clipPath>
      </defs>
      {links.map((link) => {
        const a = [
          ...view.convertToViewportPoint(link.rect[0], link.rect[1]),
          ...view.convertToViewportPoint(link.rect[2], link.rect[3]),
        ];
        const x = Math.max(0, Math.min(a[0], a[2])),
          y = Math.max(0, Math.min(a[1], a[3]));
        const width = Math.min(view.width, Math.max(a[0], a[2])) - x,
          height = Math.min(view.height, Math.max(a[1], a[3])) - y;
        if (width <= 0 || height <= 0) return null;
        const available =
          link.target.kind === "uri" ||
          (link.target.kind === "page" && resolve(link.target.page) !== null);
        const description =
          link.target.kind === "page"
            ? available
              ? `Open sheet ${pageNumber(project, resolve(link.target.page)!)}`
              : "Excluded destination sheet"
            : link.target.kind === "uri"
              ? `Open in browser: ${link.target.url}`
              : link.target.kind === "unavailable"
                ? link.target.reason
                : "No local destination";
        return (
          <g
            key={link.id}
            role="link"
            tabIndex={0}
            aria-label={`PDF link: ${link.label}`}
            className="pdf-local-link"
            data-available={available}
            onPointerDown={(e) => {
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(link.target);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onNavigate(link.target);
              }
            }}
          >
            {link.regions.map((region, i) => (
              <polygon
                key={i}
                points={region
                  .map((p) => view.convertToViewportPoint(p.x, p.y).join(","))
                  .join(" ")}
              />
            ))}
            <title>
              {link.label} · {description}
              {link.target.kind === "page" && link.target.warning
                ? ` · ${link.target.warning}`
                : ""}
            </title>
          </g>
        );
      })}
    </g>
  );
}

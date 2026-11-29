export type ReviewCenter = { x: number; y: number };
export type ReviewSize = { width: number; height: number };
export const reviewPadding = 24;
export function paperPosition(paper: ReviewSize, viewport: ReviewSize) {
  return {
    left: Math.max(reviewPadding, (viewport.width - paper.width) / 2),
    top: Math.max(reviewPadding, (viewport.height - paper.height) / 2),
    width: Math.max(viewport.width, paper.width + 2 * reviewPadding),
    height: Math.max(viewport.height, paper.height + 2 * reviewPadding),
  };
}
const clamp = (value: number, minimum: number, maximum: number) =>
  Math.max(minimum, Math.min(maximum, value));
export function reviewScroll(
  center: ReviewCenter,
  paper: ReviewSize,
  viewport: ReviewSize,
) {
  const box = paperPosition(paper, viewport);
  return {
    left: clamp(
      box.left + center.x * paper.width - viewport.width / 2,
      0,
      box.width - viewport.width,
    ),
    top: clamp(
      box.top + center.y * paper.height - viewport.height / 2,
      0,
      box.height - viewport.height,
    ),
  };
}
export function reviewCenter(
  scroll: { left: number; top: number },
  paper: ReviewSize,
  viewport: ReviewSize,
): ReviewCenter {
  const box = paperPosition(paper, viewport);
  return {
    x: clamp((scroll.left + viewport.width / 2 - box.left) / paper.width, 0, 1),
    y: clamp((scroll.top + viewport.height / 2 - box.top) / paper.height, 0, 1),
  };
}
/** Offset is right working-sheet position minus left working-sheet position.
 * Missing partners stay missing; never silently choose an unrelated end sheet. */
export function partnerIndex(
  index: number,
  side: "left" | "right",
  offset: number,
  count: number,
) {
  const target = index + (side === "left" ? offset : -offset);
  return target >= 0 && target < count ? target : null;
}

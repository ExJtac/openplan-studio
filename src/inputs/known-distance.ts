import { units, type Unit } from "../model";

// A plain number uses the chosen units. Explicit dimensions retain their
// physical length even if the user changes how measurements are displayed.
export function knownDistance(text: string, unit: Unit) {
  const value = text
    .trim()
    .toLowerCase()
    .replace(/[′’]/g, "'")
    .replace(/[″”]/g, '"');
  const decimal = /^(\d+(?:\.\d*)?|\.\d+)\s*(ft|in|mm|m|'|")?$/.exec(value);
  let meters = 0;
  if (decimal) {
    const suffix = decimal[2];
    const source: Unit =
      suffix === "'"
        ? "ft"
        : suffix === '"'
          ? "in"
          : ((suffix || unit) as Unit);
    meters = Number(decimal[1]) * units[source];
  } else {
    const dimension =
      /^(?:(\d+)\s*(?:'|ft)\s*-?\s*)?(?:(\d+(?:\.\d+)?)\s+)?(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?\s*("|in)?$/.exec(
        value,
      );
    if (dimension) {
      const [, feet, whole, numerator, denominator, inches] = dimension;
      const fraction = Number(numerator) / Number(denominator ?? 1);
      const amount = Number(whole ?? 0) + fraction;
      if (
        (whole === undefined ||
          (denominator && Number.isInteger(Number(whole)))) &&
        (!denominator || Number.isInteger(Number(numerator))) &&
        (feet === undefined || amount < 12)
      )
        meters =
          Number(feet ?? 0) * units.ft +
          amount * units[feet !== undefined || inches ? "in" : unit];
    }
  }
  const distance = meters / units[unit];
  if (!Number.isFinite(distance) || distance <= 0)
    throw new Error(
      "Enter a positive length, such as 12, 10′ 6 1/2″, or 3000 mm.",
    );
  return distance;
}

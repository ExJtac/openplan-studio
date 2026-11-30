/** One URL policy for native handoff, PDF parsing and authoring. */
export function externalURL(value) {
  if (typeof value !== "string" || /[\s\u0000-\u001f\u007f\\]/u.test(value))
    throw new Error(
      "Enter an absolute HTTP or HTTPS URL without spaces or control characters.",
    );
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Enter an absolute HTTP or HTTPS URL.");
  }
  if (
    !/^https?:\/\//i.test(value) ||
    !["http:", "https:"].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password
  )
    throw new Error(
      "Only HTTP and HTTPS URLs without embedded credentials can be opened.",
    );
  return url.href;
}

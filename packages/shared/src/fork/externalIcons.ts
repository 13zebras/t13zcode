/** An inline `data:` image loads without a request, so it is the one icon address that is always kept. */
function inlineIconUrl(url: string | null | undefined): string | null {
  return url && /^data:/i.test(url) ? url : null;
}

/** A tool row's site icon with `externalIcons` off: only an inline image the provider sent. */
export function localToolActivityFaviconUrl(
  icon: { readonly faviconUrl?: string | undefined; readonly faviconUrlDark?: string | undefined },
  appearance: "light" | "dark",
): string | null {
  return (
    (appearance === "dark" ? inlineIconUrl(icon.faviconUrlDark) : null) ??
    inlineIconUrl(icon.faviconUrl)
  );
}

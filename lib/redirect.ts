export type RawSearchParams = Record<string, string | string[] | undefined>;

/** Build a redirect URL preserving every query parameter from Next.js searchParams. */
export function redirectWithQuery(pathname: string, searchParams: RawSearchParams): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) {
      for (const item of value) qs.append(key, item);
    } else if (value !== undefined) {
      qs.set(key, value);
    }
  }
  const suffix = qs.toString();
  return suffix ? `${pathname}?${suffix}` : pathname;
}

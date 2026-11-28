/** Legacy IANA name -> canonical name (copied from mockups/settings.html). */
export const TZ_ALIASES: Record<string, string> = {
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "Pacific/Truk": "Pacific/Chuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Asia/Ulan_Bator": "Asia/Ulaanbaatar",
};

export function canonicalTimeZone(tz: string, supported: string[]): string {
  const canonical = TZ_ALIASES[tz] ?? tz;
  if (supported.includes(canonical)) return canonical;
  if (supported.includes(tz)) return tz;
  const alias = Object.keys(TZ_ALIASES).find(
    (k) => TZ_ALIASES[k] === canonical && supported.includes(k),
  );
  return alias ?? canonical;
}

/** Same zone once legacy aliases are normalised (never "same offset"). */
export function sameTz(a: string, b: string): boolean {
  return (TZ_ALIASES[a] ?? a) === (TZ_ALIASES[b] ?? b);
}

/** Display name of a zone: canonical, underscores as spaces ("Asia/Ho Chi Minh"). */
export function tzLabel(tz: string): string {
  return (TZ_ALIASES[tz] ?? tz).replace(/_/g, " ");
}

const runtimeNames = new Map<string, string>();

/**
 * A spelling of `tz` this browser's Intl accepts. We always STORE the canonical name, but an
 * older ICU (before 72) rejects e.g. "Europe/Kyiv" and only knows "Europe/Kiev": try the
 * canonical name first, then its legacy aliases. Throws RangeError when no spelling works.
 */
export function runtimeTimeZone(tz: string): string {
  const known = runtimeNames.get(tz);
  if (known) return known;
  const canonical = TZ_ALIASES[tz] ?? tz;
  const candidates = [canonical, tz, ...Object.keys(TZ_ALIASES).filter((k) => TZ_ALIASES[k] === canonical)];
  for (const name of new Set(candidates)) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: name });
      runtimeNames.set(tz, name);
      return name;
    } catch {
      // try the next spelling
    }
  }
  throw new RangeError(`Invalid time zone: ${tz}`);
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: runtimeTimeZone(timeZone),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function localDay(at: number, timeZone: string): string {
  const parts = formatterFor(timeZone).formatToParts(new Date(at));
  const get = (type: string): string => {
    const value = parts.find((p) => p.type === type)?.value;
    if (!value) throw new Error(`localDay: missing "${type}" for ${timeZone}`);
    return value;
  };
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function toUtc(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  return new Date(toUtc(day) + n * 86_400_000).toISOString().slice(0, 10);
}

export function dayDiff(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

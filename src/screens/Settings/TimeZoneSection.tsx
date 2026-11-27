import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { TZ_ALIASES, canonicalTimeZone, sameTz, tzLabel } from "../../learning/day";
import { Icon } from "../../ui/Icon";

export const TZ_LOCK_MS = 24 * 3600_000;

function tzOffset(tz: string, at: Date): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

/** Every zone this browser knows, with the device's zone as one of its entries (aliases normalised). */
function zoneList(): { zones: string[]; device: string } {
  const raw = new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const zones = [...(intl.supportedValuesOf?.("timeZone") ?? [])];
  const device = canonicalTimeZone(raw, zones);
  if (!zones.includes(device)) zones.push(device);
  return { zones, device };
}

export interface TimeZoneSectionProps {
  /** The stored (canonical) zone. */
  timeZone: string;
  uiLanguage: string;
  /** Server time (ms) of the last change; the next one is allowed 24 h later. Null: never / guest. */
  changedAt: number | null;
  /** Account still loading its stamp, or a change in flight: changes wait. */
  loading: boolean;
  /** The account's profile could not be read: the stamp is unknown, so changes wait for a retry. */
  loadError?: boolean;
  onRetry?(): void;
  onChange(tz: string): void;
}

/** Port of the mockup's time-zone block: live clock, canonical labels, device shortcut, 24 h lock. */
export function TimeZoneSection({ timeZone, uiLanguage, changedAt, loading, loadError = false, onRetry, onChange }: TimeZoneSectionProps) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const [{ zones, device }] = useState(zoneList);
  const canonical = canonicalTimeZone(timeZone, zones);
  const value = zones.includes(canonical) ? canonical : (zones.find((z) => sameTz(z, canonical)) ?? canonical);
  // ~400 offsets: computed once per selected zone, not on every clock tick.
  const options = useMemo(() => {
    const at = new Date();
    const list = zones.includes(value) ? zones : [...zones, value];
    return list.map((z) => ({ z, label: `${tzLabel(z)} (${tzOffset(z, at)})` }));
  }, [zones, value]);

  const locale = uiLanguage === "vi" ? "vi-VN" : "en-GB";
  const nextAllowed = changedAt === null ? null : changedAt + TZ_LOCK_MS;
  const locked = nextAllowed !== null && nextAllowed > now.getTime();
  const disabled = locked || loading || loadError;
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: value, hour: "2-digit", minute: "2-digit" }).format(now);
  const date = new Intl.DateTimeFormat(locale, { timeZone: value, weekday: "long", day: "numeric", month: "long" }).format(now);
  const nextText =
    nextAllowed === null
      ? ""
      : new Intl.DateTimeFormat(locale, { timeZone: value, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(nextAllowed));

  const pick = (z: string) => {
    if (disabled || sameTz(z, timeZone)) return;
    onChange(TZ_ALIASES[z] ?? z); // always store the canonical name
  };

  return (
    <section className="set-section" aria-labelledby="h-tz">
      <header>
        <h2 id="h-tz">{t("settings.tz.title")}</h2>
        <p>{t("settings.tz.lede")}</p>
      </header>
      <div className="set-body">
        <div className="tz-now">
          <span className="tz-clock" data-testid="tz-clock">{clock}</span>
          <span className="tz-meta">
            <strong data-testid="tz-name">{`${tzLabel(value)} (${tzOffset(value, now)})`}</strong>
            <span>{t("settings.tz.today", { date })}</span>
          </span>
        </div>
        <div className="form-field">
          <label htmlFor="tz">{t("settings.tz.label")}</label>
          <select
            className="input"
            id="tz"
            value={value}
            disabled={disabled}
            aria-describedby={locked ? "tz-locked" : "tz-note"}
            onChange={(e) => pick(e.target.value)}
          >
            {options.map((o) => (
              <option key={o.z} value={o.z}>
                {o.label}
              </option>
            ))}
          </select>
          {!sameTz(value, device) && !disabled && (
            <button className="link-btn" type="button" onClick={() => pick(device)}>
              {t("settings.tz.useDevice", { tz: tzLabel(device) })}
            </button>
          )}
        </div>
        {loadError && (
          <div className="tz-warn tz-error" role="alert">
            <Icon name="alert" size="sm" />
            <span>
              {t("settings.tz.loadFailed")}{" "}
              <button className="link-btn" type="button" onClick={onRetry}>
                {t("settings.tz.retry")}
              </button>
            </span>
          </div>
        )}
        {locked && (
          <p className="tz-warn tz-locked" id="tz-locked" data-testid="tz-locked">
            <Icon name="clock" size="sm" />
            <span>{t("settings.tz.locked", { time: nextText })}</span>
          </p>
        )}
        <p className="tz-warn" id="tz-note">
          <Icon name="alert" size="sm" />
          <span>{t("settings.tz.note")}</span>
        </p>
      </div>
    </section>
  );
}

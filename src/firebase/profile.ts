import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { TZ_ALIASES } from "../learning/day";
import type { Prefs, TranslationLanguage, UiLanguage } from "../local/store";
import { profilePath } from "./paths";

// Loaded lazily (static firebase/firestore import), like sync.ts.

export const PROFILE_SCHEMA_VERSION = 1;
export const DAILY_GOALS = [30, 60, 120, 200] as const;

/** users/{uid}: the fields the app reads back (timestamps are not needed client-side). */
export interface Profile {
  displayName?: string;
  uiLanguage: UiLanguage;
  translationLanguage: TranslationLanguage;
  timezone: string;
  dailyGoalXp: number;
  schemaVersion: number;
}

export interface NewProfile {
  displayName?: string | null;
  uiLanguage: UiLanguage;
  translationLanguage: TranslationLanguage;
  timezone: string;
  dailyGoalXp: number;
}

export async function readProfile(db: Firestore, uid: string): Promise<Profile | null> {
  const snap = await getDoc(doc(db, profilePath(uid)));
  return snap.exists() ? (snap.data() as Profile) : null;
}

/**
 * Writes the onboarding profile. The time zone is stored canonical (Edge reports "Asia/Saigon").
 * Both stamps are server timestamps: the rules require `timezoneChangedAt == request.time`.
 */
export async function createProfile(db: Firestore, uid: string, p: NewProfile): Promise<void> {
  const name = p.displayName?.trim().slice(0, 60);
  await setDoc(doc(db, profilePath(uid)), {
    ...(name ? { displayName: name } : {}),
    uiLanguage: p.uiLanguage,
    translationLanguage: p.translationLanguage,
    timezone: TZ_ALIASES[p.timezone] ?? p.timezone,
    timezoneChangedAt: serverTimestamp(),
    dailyGoalXp: p.dailyGoalXp,
    onboardedAt: serverTimestamp(),
    schemaVersion: PROFILE_SCHEMA_VERSION,
  });
}

/** The account's preferences for the local store (the account wins on this device). */
export function profileToPrefs(p: Profile): Partial<Prefs> {
  const out: Partial<Prefs> = { languageChosen: true };
  if (p.uiLanguage === "en" || p.uiLanguage === "vi") out.uiLanguage = p.uiLanguage;
  if (p.translationLanguage === "vi" || p.translationLanguage === "none") out.translationLanguage = p.translationLanguage;
  if (typeof p.timezone === "string" && p.timezone) out.timeZone = p.timezone;
  if ((DAILY_GOALS as readonly number[]).includes(p.dailyGoalXp)) out.dailyGoalXp = p.dailyGoalXp;
  return out;
}

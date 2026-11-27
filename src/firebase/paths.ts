export const profilePath = (uid: string): string => `users/${uid}`;
export const learningPath = (uid: string): string => `users/${uid}/state/learning`;
export const daysPath = (uid: string): string => `users/${uid}/days`;
export const dayPath = (uid: string, day: string): string => `users/${uid}/days/${day}`;

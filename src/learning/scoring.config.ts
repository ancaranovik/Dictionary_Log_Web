export const SCORING = {
  thresholds: { learning: 40, mastered: 80 },
  flashcards: { again: -3, hard: 3, good: 6 },
  choice: { correct: 8, wrong: -8 },
  matching: { firstTryMax: 5, wrong: -5 },
  typing: { firstTry: 15, afterFix: 8, afterHint: 4, wrong: -10 },
  dailyCap: { plus: 20, minus: -20 },
  intervalDays: { learning: 1, familiar: 3, mastered: 7 },
  xp: { correct: 10, typingCorrect: 15, flashcardRating: 5 },
  bonus: { comboPerStep: 2, comboMax: 10, sessionComplete: 20, matchingBestTime: 30 },
  weak: { recentWindow: 3, scoreBelow: 40 },
  smartMixNewShare: 0.2,
  dailyGoalOptions: [30, 60, 120, 200],
  dailyGoalDefault: 60,
} as const;

export type ScoringConfig = typeof SCORING;

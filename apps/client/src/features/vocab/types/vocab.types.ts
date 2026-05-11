export interface VocabStats {
  categories: Record<string, number>;
  total: number;
  due: number;
}

export interface VocabWord {
  id: string;
  title: string;
  reviewCount: number;
  forgetCount: number;
  userNotes?: string;
  userMeaning?: string;
  status: string;
  isNew: boolean;
}

export interface VocabSettings {
  dailyNewWords: number;
}

export interface DailyTasks {
  round: number;
  words: VocabWord[];
  currentIndex: number;
  round1Results: Record<string, string>;
  round2WordIds: string[];
  stats: { known: number; unknown: number; mastered: number };
  settings: VocabSettings;
  done?: boolean;
  resumed?: boolean;
}

export interface ReviewResult {
  oldStatus: string;
  newStatus: string;
  reviewCount: number;
  forgetCount: number;
  nextReviewDate: string | null;
  category: string;
}

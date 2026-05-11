import api from "@/lib/api-client";
import { VocabStats, DailyTasks, ReviewResult, VocabSettings } from "../types/vocab.types";

export async function getVocabStats(): Promise<VocabStats> {
  const req = await api.post<VocabStats>("/vocab/stats");
  return req.data;
}

export async function getDailyTasks(): Promise<DailyTasks> {
  const req = await api.post<DailyTasks>("/vocab/daily-tasks");
  return req.data;
}

export async function reviewWord(
  pageId: string,
  data: { known: boolean; mastered: boolean; userNotes?: string; userMeaning?: string },
): Promise<ReviewResult> {
  const req = await api.post<ReviewResult>(`/vocab/${pageId}/review`, data);
  return req.data;
}

export async function saveSession(data: {
  currentRound: number;
  currentIndex: number;
  round1Results: Record<string, string>;
  round2WordIds: string[];
  stats: { known: number; unknown: number; mastered: number };
}) {
  const req = await api.post("/vocab/save-session", data);
  return req.data;
}

export async function updateVocabSettings(data: VocabSettings): Promise<VocabSettings> {
  const req = await api.post<VocabSettings>("/vocab/settings", data);
  return req.data;
}

export async function resetVocabSession(): Promise<{ message: string }> {
  const req = await api.post<{ message: string }>("/vocab/reset");
  return req.data;
}

import { Injectable } from "@nestjs/common";
import { KyselyDB } from "@docmost/db/types/kysely.types";
import { InjectKysely } from "nestjs-kysely";
import { sql } from "kysely";

// kaoyan-english algorithm
const REVIEW_INTERVALS = [1, 3, 7];
const MASTERED_INTERVAL = 90;

function newStatusAfterReview(known: boolean, mastered: boolean, reviewCount: number) {
  if (mastered) return { status: "mastered", reviewCount: 3, forgetDelta: 0 };
  if (!known) return { status: "learning", reviewCount: 0, forgetDelta: 1 };
  const newCount = reviewCount + 1;
  if (newCount >= REVIEW_INTERVALS.length) return { status: "mastered", reviewCount: newCount, forgetDelta: 0 };
  return { status: "review", reviewCount: newCount, forgetDelta: 0 };
}

function calcNextReview(known: boolean, mastered: boolean, reviewCount: number): string | null {
  const today = new Date();
  if (mastered || (!known ? false : reviewCount + 1 >= REVIEW_INTERVALS.length)) {
    today.setDate(today.getDate() + MASTERED_INTERVAL);
    return today.toISOString().split("T")[0];
  }
  if (!known) { today.setDate(today.getDate() + 1); return today.toISOString().split("T")[0]; }
  today.setDate(today.getDate() + REVIEW_INTERVALS[reviewCount + 1]);
  return today.toISOString().split("T")[0];
}

function categoryFor(status: string, reviewCount: number): string {
  if (status === "mastered") return "太熟悉";
  if (status === "new") return "还没学习";
  if (status === "learning") return "一轮掌握";
  if (reviewCount >= 3) return "三轮掌握";
  if (reviewCount >= 2) return "二轮掌握";
  return "一轮掌握";
}

@Injectable()
export class VocabService {
  constructor(@InjectKysely() private readonly db: KyselyDB) {}

  async getCategoryIds(workspaceId: string): Promise<Record<string, string>> {
    const r = await sql<{ title: string; id: string }>`
      SELECT p.title, p.id FROM pages p
      JOIN pages vocab ON vocab.id = p.parent_page_id AND vocab.deleted_at IS NULL
      JOIN pages p201 ON p201.id = vocab.parent_page_id AND p201.deleted_at IS NULL
      WHERE p201.title = '201' AND vocab.title = ${'单词模块'}
        AND p.title = ANY(ARRAY['还没学习','一轮掌握','二轮掌握','三轮掌握','太熟悉'])
        AND p.deleted_at IS NULL AND p.workspace_id = ${workspaceId}
    `.execute(this.db);
    const result: Record<string, string> = {};
    for (const row of r.rows) result[row.title] = row.id;
    return result;
  }

  async getConfig(key: string, workspaceId: string): Promise<string> {
    const r = await sql<{ value: string }>`
      SELECT value FROM app_config WHERE key = ${key} AND workspace_id = ${workspaceId}
    `.execute(this.db);
    return r.rows[0]?.value ?? "";
  }

  async setConfig(key: string, value: string, workspaceId: string) {
    await sql`
      INSERT INTO app_config (key, value, workspace_id, updated_at)
      VALUES (${key}, ${value}, ${workspaceId}, now())
      ON CONFLICT (key) DO UPDATE SET value = ${value}, updated_at = now()
    `.execute(this.db);
  }

  // ── Stats ──────────────────────────────────────────────────────────────

  async getStats(workspaceId: string) {
    const catIds = await this.getCategoryIds(workspaceId);
    const stats: Record<string, number> = {};
    const today = new Date().toISOString().split("T")[0];

    for (const [cat, cid] of Object.entries(catIds)) {
      const r = await sql<{ cnt: number }>`
        SELECT count(*)::int as cnt FROM pages
        WHERE parent_page_id = ${cid} AND deleted_at IS NULL
      `.execute(this.db);
      stats[cat] = r.rows[0]?.cnt ?? 0;
    }

    const dueR = await sql<{ cnt: number }>`
      SELECT count(*)::int as cnt FROM word_progress wp
      JOIN pages p ON p.id = wp.page_id AND p.deleted_at IS NULL
      WHERE wp.next_review_date <= ${today}
        AND wp.status NOT IN ('new', 'mastered')
        AND wp.workspace_id = ${workspaceId}
    `.execute(this.db);

    return {
      categories: stats,
      total: Object.values(stats).reduce((a, b) => a + b, 0),
      due: dueR.rows[0]?.cnt ?? 0,
    };
  }

  // ── Daily Tasks ────────────────────────────────────────────────────────

  async getDailyTasks(workspaceId: string) {
    const today = new Date().toISOString().split("T")[0];
    const dailyNew = parseInt(await this.getConfig("daily_new_words", workspaceId), 10) || 50;
    const catIds = await this.getCategoryIds(workspaceId);

    // Due review words
    const reviewR = await sql`
      SELECT p.id, p.title, wp.review_count, wp.forget_count,
             COALESCE(wp.user_notes, '') as user_notes,
             COALESCE(wp.user_meaning, '') as user_meaning,
             wp.status
      FROM word_progress wp
      JOIN pages p ON p.id = wp.page_id AND p.deleted_at IS NULL
      WHERE wp.status IN ('learning', 'review')
        AND wp.next_review_date <= ${today}
        AND wp.workspace_id = ${workspaceId}
      ORDER BY wp.next_review_date ASC
    `.execute(this.db);

    // New words from 还没学习
    const learnedR = await sql<{ cnt: number }>`
      SELECT count(*)::int as cnt FROM word_progress WHERE workspace_id = ${workspaceId}
    `.execute(this.db);
    const learnedCount = learnedR.rows[0]?.cnt ?? 0;

    const newR = await sql`
      SELECT p.id, p.title FROM pages p
      LEFT JOIN word_progress wp ON wp.page_id = p.id
      WHERE p.parent_page_id = ${catIds["还没学习"]}
        AND p.deleted_at IS NULL AND wp.page_id IS NULL
      ORDER BY p.id ASC
      OFFSET ${learnedCount} LIMIT ${dailyNew}
    `.execute(this.db);

    const allWords = [
      ...reviewR.rows.map((w: any) => ({
        id: w.id, title: w.title,
        reviewCount: w.review_count ?? 0, forgetCount: w.forget_count ?? 0,
        userNotes: w.user_notes ?? "", userMeaning: w.user_meaning ?? "",
        status: w.status ?? "learning", isNew: false,
      })),
      ...newR.rows.map((w: any) => ({
        id: w.id, title: w.title,
        reviewCount: 0, forgetCount: 0,
        userNotes: "", userMeaning: "",
        status: "new", isNew: true,
      })),
    ];

    if (allWords.length === 0) {
      return { round: 0, words: [], settings: { dailyNewWords: dailyNew }, done: true };
    }

    // Session
    const sesR = await sql`
      SELECT * FROM review_sessions
      WHERE date = ${today} AND workspace_id = ${workspaceId}
    `.execute(this.db);
    const session = sesR.rows[0] as any;

    if (session) {
      return {
        round: session.current_round,
        words: allWords,
        currentIndex: session.current_index,
        round1Results: session.round1_results ?? {},
        round2WordIds: session.round2_word_ids ?? [],
        stats: session.stats ?? { known: 0, unknown: 0, mastered: 0 },
        settings: { dailyNewWords: dailyNew },
        resumed: true,
      };
    }

    // New session
    await sql`
      INSERT INTO review_sessions (date, current_round, current_index, round1_results, round2_word_ids, stats, workspace_id)
      VALUES (${today}, 1, 0, '{}', '[]', '{"known":0,"unknown":0,"mastered":0}', ${workspaceId})
      ON CONFLICT (date, workspace_id) DO NOTHING
    `.execute(this.db);

    return {
      round: 1, words: allWords, currentIndex: 0,
      round1Results: {}, round2WordIds: [],
      stats: { known: 0, unknown: 0, mastered: 0 },
      settings: { dailyNewWords: dailyNew },
      resumed: false,
    };
  }

  // ── Session ────────────────────────────────────────────────────────────

  async saveSession(workspaceId: string, data: any) {
    const today = new Date().toISOString().split("T")[0];
    await sql`
      UPDATE review_sessions SET
        current_round = ${data.currentRound},
        current_index = ${data.currentIndex},
        round1_results = ${JSON.stringify(data.round1Results)}::jsonb,
        round2_word_ids = ${JSON.stringify(data.round2WordIds)}::jsonb,
        stats = ${JSON.stringify(data.stats)}::jsonb,
        updated_at = now()
      WHERE date = ${today} AND workspace_id = ${workspaceId}
    `.execute(this.db);
  }

  // ── Review Word ────────────────────────────────────────────────────────

  async reviewWord(pageId: string, result: { known: boolean; mastered: boolean; userNotes?: string; userMeaning?: string }, workspaceId: string) {
    const today = new Date().toISOString().split("T")[0];
    const catIds = await this.getCategoryIds(workspaceId);

    // Get or create progress
    const progR = await sql`
      SELECT * FROM word_progress WHERE page_id = ${pageId}
    `.execute(this.db);
    let progress = progR.rows[0] as any;

    if (!progress) {
      await sql`
        INSERT INTO word_progress (page_id, status, review_count, forget_count, today_round, workspace_id)
        VALUES (${pageId}, 'new', 0, 0, 0, ${workspaceId})
      `.execute(this.db);
      progress = { status: "new", review_count: 0, forget_count: 0 };
    }

    const { status: newStatus, reviewCount, forgetDelta } = newStatusAfterReview(
      result.known, result.mastered, progress.review_count ?? 0,
    );
    const newForgetCount = (progress.forget_count ?? 0) + forgetDelta;
    const nextReview = calcNextReview(result.known, result.mastered, progress.review_count ?? 0);
    const newCat = categoryFor(newStatus, reviewCount);

    // Move page between category folders
    if (catIds[newCat]) {
      const pageR = await sql<{ parent_page_id: string }>`
        SELECT parent_page_id FROM pages WHERE id = ${pageId}
      `.execute(this.db);
      const oldParent = pageR.rows[0]?.parent_page_id;
      if (oldParent !== catIds[newCat]) {
        await sql`
          UPDATE pages SET parent_page_id = ${catIds[newCat]} WHERE id = ${pageId}
        `.execute(this.db);
      }
    }

    // Update progress
    await sql`
      UPDATE word_progress SET
        status = ${newStatus},
        review_count = ${reviewCount},
        forget_count = ${newForgetCount},
        next_review_date = ${nextReview ? nextReview : null},
        last_review_date = ${today},
        user_notes = ${result.userNotes ?? ""},
        user_meaning = ${result.userMeaning ?? ""},
        updated_at = now()
      WHERE page_id = ${pageId}
    `.execute(this.db);

    return {
      oldStatus: progress.status ?? "new",
      newStatus, reviewCount, forgetCount: newForgetCount,
      nextReviewDate: nextReview, category: newCat,
    };
  }

  async updateSettings(dailyNewWords: number, workspaceId: string) {
    await this.setConfig("daily_new_words", String(dailyNewWords), workspaceId);
    return { dailyNewWords };
  }

  async resetSession(workspaceId: string) {
    const today = new Date().toISOString().split("T")[0];
    await sql`
      DELETE FROM review_sessions WHERE date = ${today} AND workspace_id = ${workspaceId}
    `.execute(this.db);
    return { message: "Session reset" };
  }
}

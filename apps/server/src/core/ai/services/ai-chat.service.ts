import { Inject, Injectable } from "@nestjs/common";
import { KyselyDB } from "@docmost/db/types/kysely.types";
import { InjectKysely } from "nestjs-kysely";
import { AiDriver } from "../../../integrations/ai/ai.provider";
import { AI_DRIVER } from "../../../integrations/ai/ai.module";
import { sql } from "kysely";
import { v7 as uuid7 } from "uuid";

@Injectable()
export class AiChatService {
  constructor(
    @Inject(AI_DRIVER) private readonly driver: AiDriver,
    @InjectKysely() private readonly db: KyselyDB,
  ) {}

  async createChat(workspaceId: string, creatorId: string) {
    const id = uuid7();
    const now = new Date().toISOString();
    await sql`
      INSERT INTO ai_chats (id, workspace_id, creator_id, created_at, updated_at)
      VALUES (${id}, ${workspaceId}, ${creatorId}, ${now}, ${now})
    `.execute(this.db);
    return { id, workspaceId, creatorId, title: null, createdAt: now, updatedAt: now };
  }

  async listChats(workspaceId: string, creatorId: string, cursor?: string, limit = 20) {
    let query = sql`
      SELECT id, workspace_id, creator_id, title, created_at, updated_at
      FROM ai_chats
      WHERE workspace_id = ${workspaceId} AND creator_id = ${creatorId} AND deleted_at IS NULL
      ORDER BY updated_at DESC
    `;
    const result = await query.execute(this.db);
    const items: any[] = result.rows;
    return {
      items,
      meta: { limit, hasNextPage: false, hasPrevPage: false, nextCursor: null, prevCursor: null },
    };
  }

  async getChatInfo(chatId: string, workspaceId: string) {
    const chatR = await sql`
      SELECT id, workspace_id, creator_id, title, created_at, updated_at
      FROM ai_chats WHERE id = ${chatId} AND workspace_id = ${workspaceId} AND deleted_at IS NULL
    `.execute(this.db);
    const chat = chatR.rows[0] as any;
    if (!chat) return null;

    const msgR = await sql`
      SELECT id, chat_id, user_id, role, content, tool_calls, metadata, created_at
      FROM ai_chat_messages
      WHERE chat_id = ${chatId} AND deleted_at IS NULL
      ORDER BY created_at ASC
    `.execute(this.db);

    return { chat, messages: msgR.rows };
  }

  async deleteChat(chatId: string) {
    await sql`
      UPDATE ai_chats SET deleted_at = now() WHERE id = ${chatId}
    `.execute(this.db);
    await sql`
      UPDATE ai_chat_messages SET deleted_at = now() WHERE chat_id = ${chatId}
    `.execute(this.db);
  }

  async updateChatTitle(chatId: string, title: string) {
    await sql`
      UPDATE ai_chats SET title = ${title}, updated_at = now() WHERE id = ${chatId}
    `.execute(this.db);
  }

  async searchChats(workspaceId: string, creatorId: string, query: string) {
    const r = await sql`
      SELECT id, workspace_id, creator_id, title, created_at, updated_at
      FROM ai_chats
      WHERE workspace_id = ${workspaceId} AND creator_id = ${creatorId}
        AND deleted_at IS NULL AND title ILIKE ${"%" + query + "%"}
      ORDER BY updated_at DESC LIMIT 20
    `.execute(this.db);
    return r.rows;
  }

  async sendMessage(
    workspaceId: string,
    userId: string,
    body: { chatId?: string; content: string; mentionedPageIds?: string[]; contextPageId?: string; attachmentIds?: string[] },
    onEvent: (event: any) => void,
  ) {
    let chatId = body.chatId;

    // Create chat if needed
    if (!chatId) {
      chatId = uuid7();
      const now = new Date().toISOString();
      await sql`
        INSERT INTO ai_chats (id, workspace_id, creator_id, created_at, updated_at)
        VALUES (${chatId}, ${workspaceId}, ${userId}, ${now}, ${now})
      `.execute(this.db);
      onEvent({ type: "chat_created", chatId });
    }

    // Save user message
    const userMsgId = uuid7();
    const metadata: any = {};
    if (body.mentionedPageIds?.length) metadata.mentionedPageIds = body.mentionedPageIds;
    if (body.contextPageId) metadata.contextPageId = body.contextPageId;
    if (body.attachmentIds?.length) metadata.attachments = body.attachmentIds;

    await sql`
      INSERT INTO ai_chat_messages (id, chat_id, workspace_id, user_id, role, content, metadata, created_at, updated_at)
      VALUES (${userMsgId}, ${chatId}, ${workspaceId}, ${userId}, 'user', ${body.content}, ${JSON.stringify(metadata)}, now(), now())
    `.execute(this.db);

    // Load history (last 20 messages)
    const historyR = await sql`
      SELECT role, content FROM ai_chat_messages
      WHERE chat_id = ${chatId} AND deleted_at IS NULL
      ORDER BY created_at DESC LIMIT 20
    `.execute(this.db);
    const history = historyR.rows.reverse() as { role: string; content: string }[];

    // Build messages array for AI
    const messages: any[] = [];
    messages.push({ role: "system", content: "You are a helpful AI assistant integrated into a notes and documentation app called Docmost. Answer helpfully and concisely. Use the context provided to give relevant answers." });

    const getPageText = async (pageId: string): Promise<{ title: string; text: string } | null> => {
      // Try by id first, then by slug_id
      let r = await sql<{ title: string; text_content: string }>`
        SELECT title, text_content FROM pages WHERE id = ${pageId} AND deleted_at IS NULL
      `.execute(this.db);
      if (!r.rows[0]?.text_content) {
        r = await sql<{ title: string; text_content: string }>`
          SELECT title, text_content FROM pages WHERE slug_id = ${pageId} AND deleted_at IS NULL
        `.execute(this.db);
      }
      const p = r.rows[0];
      return p?.text_content ? { title: p.title || "Untitled", text: p.text_content } : null;
    };

    // Add page context
    if (body.contextPageId) {
      const ctx = await getPageText(body.contextPageId);
      if (ctx) {
        messages.push({ role: "system", content: `Current page "${ctx.title}":\n${ctx.text.substring(0, 4000)}` });
      }
    }

    // Add mentioned pages
    if (body.mentionedPageIds?.length) {
      for (const pid of body.mentionedPageIds) {
        const ctx = await getPageText(pid);
        if (ctx) {
          messages.push({ role: "system", content: `Referenced page "${ctx.title}":\n${ctx.text.substring(0, 2000)}` });
        }
      }
    }

    // Add history + current message
    for (const h of history) {
      messages.push({ role: (h.role as string) ?? "user", content: (h.content as string) ?? "" });
    }

    // Stream
    let fullContent = "";
    let usage: any = undefined;
    const assistantMsgId = uuid7();

    await this.driver.chatCompletionStream(
      { messages, temperature: 0.7 },
      (text) => {
        fullContent += text;
        onEvent({ type: "content", text });
      },
      (u) => {
        usage = u;
        // Save assistant message
        sql`
          INSERT INTO ai_chat_messages (id, chat_id, workspace_id, user_id, role, content, metadata, created_at, updated_at)
          VALUES (${assistantMsgId}, ${chatId}, ${workspaceId}, ${userId}, 'assistant', ${fullContent}, ${JSON.stringify({ tokenUsage: usage })}, now(), now())
        `.execute(this.db).catch(() => {});

        // Auto-title: use first message content if chat has no title
        sql`
          UPDATE ai_chats SET title = ${body.content.substring(0, 100)}, updated_at = now()
          WHERE id = ${chatId} AND title IS NULL
        `.execute(this.db).catch(() => {});

        onEvent({ type: "done", messageId: assistantMsgId, usage });
      },
      (err) => {
        onEvent({ type: "error", message: err.message, retryable: true });
      },
    );
  }
}

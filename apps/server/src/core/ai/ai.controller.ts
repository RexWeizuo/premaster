import {
  Body, Controller, HttpCode, HttpStatus, Post, Req, Res, UseGuards,
} from "@nestjs/common";
import { FastifyReply, FastifyRequest } from "fastify";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AuthUser } from "../../common/decorators/auth-user.decorator";
import { AuthWorkspace } from "../../common/decorators/auth-workspace.decorator";
import { User, Workspace } from "@docmost/db/types/entity.types";
import { AiService } from "./services/ai.service";
import { AiChatService } from "./services/ai-chat.service";
import { AiGenerateDto, AiChatSendDto } from "./dto/ai.dto";

function sseHeader(reply: FastifyReply) {
  reply.header("Content-Type", "text/event-stream");
  reply.header("Cache-Control", "no-cache");
  reply.header("Connection", "keep-alive");
  reply.header("X-Accel-Buffering", "no");
}

function sseSend(raw: any, event: string, data: any) {
  raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function sseDone(raw: any) {
  raw.write(`data: [DONE]\n\n`);
  raw.end();
}

@UseGuards(JwtAuthGuard)
@Controller("ai")
export class AiController {
  constructor(
    private readonly aiService: AiService,
    private readonly aiChatService: AiChatService,
  ) {}

  // ── Editor AI ──────────────────────────────────────────────────────────

  @HttpCode(HttpStatus.OK)
  @Post("generate/stream")
  async generateStream(
    @Body() dto: AiGenerateDto,
    @AuthWorkspace() _workspace: Workspace,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    sseHeader(reply);
    const raw = reply.raw;

    await this.aiService.generateStream(
      dto.action,
      dto.content,
      dto.prompt,
      (text) => {
        if (!raw.destroyed) sseSend(raw, "content", { content: text });
      },
      (usage) => {
        if (!raw.destroyed) {
          sseSend(raw, "done", { content: "", usage });
          sseDone(raw);
        }
      },
      (err) => {
        if (!raw.destroyed) {
          sseSend(raw, "error", { error: err.message });
          sseDone(raw);
        }
      },
    );
  }

  // ── AI Chat CRUD ───────────────────────────────────────────────────────

  @HttpCode(HttpStatus.OK)
  @Post("chats/create")
  async createChat(@AuthUser() user: User, @AuthWorkspace() ws: Workspace) {
    return this.aiChatService.createChat(ws.id, user.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post("chats")
  async listChats(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() body?: any) {
    return this.aiChatService.listChats(ws.id, user.id, body?.cursor, body?.limit);
  }

  @HttpCode(HttpStatus.OK)
  @Post("chats/info")
  async getChatInfo(@Body() body: { chatId: string }, @AuthWorkspace() ws: Workspace) {
    return this.aiChatService.getChatInfo(body.chatId, ws.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post("chats/delete")
  async deleteChat(@Body() body: { chatId: string }) {
    await this.aiChatService.deleteChat(body.chatId);
    return {};
  }

  @HttpCode(HttpStatus.OK)
  @Post("chats/update")
  async updateChat(@Body() body: { chatId: string; title: string }) {
    await this.aiChatService.updateChatTitle(body.chatId, body.title);
    return {};
  }

  @HttpCode(HttpStatus.OK)
  @Post("chats/search")
  async searchChats(@AuthUser() user: User, @AuthWorkspace() ws: Workspace, @Body() body: { query: string }) {
    return this.aiChatService.searchChats(ws.id, user.id, body.query);
  }

  @HttpCode(HttpStatus.OK)
  @Post("chats/send")
  async sendMessage(
    @Body() dto: AiChatSendDto,
    @AuthUser() _user: User,
    @AuthWorkspace() ws: Workspace,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    sseHeader(reply);
    const raw = reply.raw;

    await this.aiChatService.sendMessage(
      ws.id, _user.id,
      {
        chatId: dto.chatId,
        content: dto.content,
        mentionedPageIds: dto.mentionedPageIds,
        contextPageId: dto.contextPageId,
        attachmentIds: dto.attachmentIds,
      },
      (event) => {
        if (raw.destroyed) return;
        if (event.type === "error") {
          sseSend(raw, "error", { error: event.message });
          sseDone(raw);
        } else {
          sseSend(raw, event.type, event);
          if (event.type === "done") sseDone(raw);
        }
      },
    );
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { AiProviderService } from '../ai-provider.service';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import { LicenseCheckService } from '../../../integrations/environment/license-check.service';
import { Feature } from '../../../common/features';
import {
  AiChat,
  AiChatMessage,
  InsertableAiChat,
  InsertableAiChatMessage,
  User,
  Workspace,
} from '@docmost/db/types/entity.types';
import { SendMessageDto } from './dto/ai-chat.dto';
import {
  ModelMessage,
  Tool,
  dynamicTool,
  jsonSchema,
} from 'ai';
import { sql } from 'kysely';
import { v7 as uuid7 } from 'uuid';
import { generateSlugId } from '../../../common/helpers';

@Injectable()
export class AiChatService {
  private readonly logger = new Logger(AiChatService.name);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly aiProvider: AiProviderService,
    private readonly env: EnvironmentService,
    private readonly licenseCheck: LicenseCheckService,
  ) {}

  async createChat(user: User, workspace: Workspace): Promise<AiChat> {
    this.requireAiChat(workspace);

    const chat: InsertableAiChat = {
      workspaceId: workspace.id,
      creatorId: user.id,
      title: null,
    };

    const result = await this.db
      .insertInto('aiChats')
      .values(chat)
      .returningAll()
      .executeTakeFirst();

    return result as AiChat;
  }

  async listChats(
    user: User,
    workspace: Workspace,
    limit = 20,
    cursor?: string,
  ) {
    this.requireAiChat(workspace);

    let query = this.db
      .selectFrom('aiChats')
      .selectAll()
      .where('workspaceId', '=', workspace.id)
      .where('creatorId', '=', user.id)
      .where('deletedAt', 'is', null)
      .orderBy('updatedAt', 'desc')
      .limit(limit + 1);

    if (cursor) {
      query = query.where('id', '<', cursor);
    }

    const chats = await query.execute();
    const hasMore = chats.length > limit;
    const items = (hasMore ? chats.slice(0, limit) : chats) as AiChat[];
    const nextCursor = hasMore ? items[items.length - 1]?.id : null;

    return {
      items,
      meta: {
        hasNextPage: hasMore,
        nextCursor,
      },
    };
  }

  async getChatInfo(
    chatId: string,
    user: User,
    workspace: Workspace,
  ): Promise<{ chat: AiChat; messages: AiChatMessage[] }> {
    this.requireAiChat(workspace);

    const chat = await this.db
      .selectFrom('aiChats')
      .selectAll()
      .where('id', '=', chatId)
      .where('workspaceId', '=', workspace.id)
      .where('creatorId', '=', user.id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();

    if (!chat) {
      throw new NotFoundException('Chat not found');
    }

    const messages = await this.db
      .selectFrom('aiChatMessages')
      .select([
        'id',
        'chatId',
        'role',
        'content',
        'toolCalls',
        'metadata',
        'createdAt',
      ])
      .where('chatId', '=', chatId)
      .where('deletedAt', 'is', null)
      .orderBy('createdAt', 'asc')
      .execute();

    return {
      chat: chat as AiChat,
      messages: messages as AiChatMessage[],
    };
  }

  async deleteChat(
    chatId: string,
    user: User,
    workspace: Workspace,
  ): Promise<void> {
    this.requireAiChat(workspace);

    const chat = await this.db
      .selectFrom('aiChats')
      .selectAll()
      .where('id', '=', chatId)
      .where('workspaceId', '=', workspace.id)
      .where('creatorId', '=', user.id)
      .executeTakeFirst();

    if (!chat) {
      throw new NotFoundException('Chat not found');
    }

    await this.db
      .updateTable('aiChats')
      .set({ deletedAt: new Date() })
      .where('id', '=', chatId)
      .execute();
  }

  async updateChat(
    chatId: string,
    title: string,
    user: User,
    workspace: Workspace,
  ): Promise<void> {
    this.requireAiChat(workspace);

    const result = await this.db
      .updateTable('aiChats')
      .set({ title, updatedAt: new Date() })
      .where('id', '=', chatId)
      .where('workspaceId', '=', workspace.id)
      .where('creatorId', '=', user.id)
      .executeTakeFirst();

    if (result.numUpdatedRows === BigInt(0)) {
      throw new NotFoundException('Chat not found');
    }
  }

  async searchChats(
    query: string,
    user: User,
    workspace: Workspace,
  ): Promise<AiChat[]> {
    this.requireAiChat(workspace);

    const searchQuery = query.trim();

    const chats = await this.db
      .selectFrom('aiChats')
      .selectAll()
      .where('workspaceId', '=', workspace.id)
      .where('creatorId', '=', user.id)
      .where('deletedAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('title', 'ilike', `%${searchQuery}%`),
          eb(
            'id',
            'in',
            eb
              .selectFrom('aiChatMessages')
              .select('chatId')
              .where('content', 'ilike', `%${searchQuery}%`)
              .where('deletedAt', 'is', null),
          ),
        ]),
      )
      .orderBy('updatedAt', 'desc')
      .limit(20)
      .execute();

    return chats as AiChat[];
  }

  async *sendMessage(
    dto: SendMessageDto,
    user: User,
    workspace: Workspace,
  ): AsyncGenerator<any> {
    this.requireAiChat(workspace);

    let chatId = dto.chatId;

    if (!chatId) {
      const chat = await this.createChat(user, workspace);
      chatId = chat.id;
      yield { type: 'chat_created', chatId };
    }

    // Save user message
    const userMsgId = uuid7();
    const userMetadata: Record<string, any> = {};

    if (dto.mentionedPageIds?.length) {
      userMetadata.mentionedPageIds = dto.mentionedPageIds;
    }
    if (dto.attachmentIds?.length) {
      userMetadata.attachmentIds = dto.attachmentIds;
    }

    await this.db
      .insertInto('aiChatMessages')
      .values({
        id: userMsgId,
        chatId,
        workspaceId: workspace.id,
        userId: user.id,
        role: 'user',
        content: dto.content,
        metadata: Object.keys(userMetadata).length ? userMetadata : null,
      } as InsertableAiChatMessage)
      .execute();

    // Auto-generate title for new chats
    const currentChat = await this.db
      .selectFrom('aiChats')
      .selectAll()
      .where('id', '=', chatId)
      .executeTakeFirst();

    if (!currentChat?.title && dto.content) {
      const title = dto.content.slice(0, 100);
      await this.db
        .updateTable('aiChats')
        .set({ title, updatedAt: new Date() })
        .where('id', '=', chatId)
        .execute();
    }

    // Build conversation history and context
    const history = await this.buildConversationHistory(chatId);
    const contextMessages = await this.buildContextMessages(dto, workspace.id);
    const systemPrompt = this.buildSystemPrompt();

    const messages: ModelMessage[] = [...contextMessages, ...history];
    const tools = this.buildTools(workspace.id);

    try {
      const result = this.aiProvider.streamText(messages, {
        system: systemPrompt,
        tools: tools as Record<string, Tool>,
        maxTokens: 4096,
      });

      let fullContent = '';
      const toolCalls: Array<{
        id: string;
        name: string;
        args: Record<string, unknown>;
        result?: unknown;
      }> = [];

      for await (const chunk of result.fullStream) {
        switch (chunk.type) {
          case 'text-delta':
            fullContent += chunk.text;
            yield { type: 'content', text: chunk.text };
            break;

          case 'tool-call': {
            const tc = {
              id: (chunk as any).toolCallId,
              name: (chunk as any).toolName,
              args: (chunk as any).input as Record<string, unknown>,
            };
            toolCalls.push(tc);
            yield { type: 'tool_call', ...tc };
            break;
          }

          case 'tool-result': {
            const existing = toolCalls.find(
              (t) => t.id === (chunk as any).toolCallId,
            );
            const output = (chunk as any).output ?? (chunk as any).result;
            if (existing) {
              existing.result = output;
            }
            yield {
              type: 'tool_result',
              id: (chunk as any).toolCallId,
              result: output,
            };
            break;
          }
        }
      }

      // Wait for final usage stats
      const usage = await result.usage;

      // Save assistant message
      const assistantMsgId = uuid7();
      await this.db
        .insertInto('aiChatMessages')
        .values({
          id: assistantMsgId,
          chatId,
          workspaceId: workspace.id,
          userId: user.id,
          role: 'assistant',
          content: fullContent || null,
          toolCalls: toolCalls.length ? JSON.parse(JSON.stringify(toolCalls)) : null,
          metadata: usage
            ? {
                tokenUsage: {
                  promptTokens: usage.inputTokens,
                  completionTokens: usage.outputTokens,
                  totalTokens: usage.totalTokens,
                },
              }
            : null,
        } as InsertableAiChatMessage)
        .execute();

      await this.db
        .updateTable('aiChats')
        .set({ updatedAt: new Date() })
        .where('id', '=', chatId)
        .execute();

      yield {
        type: 'done',
        messageId: assistantMsgId,
        usage: usage
          ? {
              promptTokens: usage.inputTokens,
              completionTokens: usage.outputTokens,
              totalTokens: usage.totalTokens,
            }
          : undefined,
      };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`Chat stream error: ${errMsg}`, error);
      yield {
        type: 'error',
        message: errMsg,
        code: 'STREAM_ERROR',
        retryable: true,
      };
    }
  }

  private async buildConversationHistory(chatId: string): Promise<ModelMessage[]> {
    const messages = await this.db
      .selectFrom('aiChatMessages')
      .select(['role', 'content', 'toolCalls'])
      .where('chatId', '=', chatId)
      .where('deletedAt', 'is', null)
      .orderBy('createdAt', 'asc')
      .limit(50)
      .execute();

    const coreMessages: ModelMessage[] = [];

    for (const msg of messages) {
      if (msg.role === 'user') {
        coreMessages.push({
          role: 'user',
          content: msg.content || '',
        });
      } else if (msg.role === 'assistant') {
        const tcs = msg.toolCalls as any[] | null;
        const parts: any[] = [];

        if (msg.content) {
          parts.push({ type: 'text', text: msg.content });
        }

        if (tcs) {
          for (const tc of tcs) {
            parts.push({
              type: 'tool-call',
              toolCallId: tc.id,
              toolName: tc.name,
              args: tc.args,
            });
          }
        }

        coreMessages.push({
          role: 'assistant',
          content: parts,
        });

        // Add tool result messages
        if (tcs) {
          for (const tc of tcs) {
            if (tc.result !== undefined) {
              coreMessages.push({
                role: 'tool' as const,
                content: [
                  {
                    type: 'tool-result' as const,
                    toolCallId: tc.id,
                    toolName: tc.name,
                    output: tc.result,
                  } as any,
                ],
              } as any);
            }
          }
        }
      }
    }

    return coreMessages;
  }

  private async buildContextMessages(
    dto: SendMessageDto,
    workspaceId: string,
  ): Promise<ModelMessage[]> {
    const contextMessages: ModelMessage[] = [];

    // Add mentioned pages content
    if (dto.mentionedPageIds?.length) {
      const pages = await this.db
        .selectFrom('pages')
        .select(['id', 'title', 'textContent', 'slugId'])
        .where('id', 'in', dto.mentionedPageIds)
        .where('workspaceId', '=', workspaceId)
        .where('deletedAt', 'is', null)
        .execute();

      for (const page of pages) {
        const textContent = page.textContent || '';
        const truncated =
          textContent.length > 5000
            ? textContent.slice(0, 5000) + '...'
            : textContent;

        contextMessages.push({
          role: 'user',
          content: `[Context from page "${page.title}"]:\n${truncated}`,
        });
      }
    }

    // Add context page
    if (
      dto.contextPageId &&
      !dto.mentionedPageIds?.includes(dto.contextPageId)
    ) {
      const page = await this.db
        .selectFrom('pages')
        .select(['id', 'title', 'textContent'])
        .where('id', '=', dto.contextPageId)
        .where('workspaceId', '=', workspaceId)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();

      if (page?.textContent) {
        const truncated =
          page.textContent.length > 5000
            ? page.textContent.slice(0, 5000) + '...'
            : page.textContent;

        contextMessages.push({
          role: 'user',
          content: `[Context from current page "${page.title}"]:\n${truncated}`,
        });
      }
    }

    // Add attachment content
    if (dto.attachmentIds?.length) {
      const attachments = await this.db
        .selectFrom('attachments')
        .select(['id', 'fileName', 'textContent', 'fileExt'])
        .where('id', 'in', dto.attachmentIds)
        .where('workspaceId', '=', workspaceId)
        .execute();

      for (const att of attachments) {
        if (att.textContent) {
          const truncated =
            att.textContent.length > 3000
              ? att.textContent.slice(0, 3000) + '...'
              : att.textContent;

          contextMessages.push({
            role: 'user',
            content: `[Content from file "${att.fileName}${att.fileExt ? '.' + att.fileExt : ''}"]:\n${truncated}`,
          });
        }
      }
    }

    return contextMessages;
  }

  private buildSystemPrompt(): string {
    return `You are Docmost AI, an intelligent assistant integrated into the Docmost workspace. You help users with their documentation, knowledge management, and various tasks.

You have access to tools that allow you to:
- Search for pages across the workspace
- Read page content
- Create and update pages
- Manage spaces
- View and add comments
- Search attachments
- View workspace members

When users ask questions:
1. Use the search_pages tool to find relevant information in the workspace
2. Use get_page to read detailed content when needed
3. Provide clear, concise answers with citations to source pages
4. When creating or updating content, use proper formatting

Always be helpful, accurate, and transparent about what you can and cannot do. If you don't find relevant information, say so.`;
  }

  private buildTools(workspaceId: string): Record<string, Tool> {
    const db = this.db;
    const logger = this.logger;

    return {
      search_pages: dynamicTool({
        description:
          'Search for pages in the workspace by title or content. Returns matching pages with their IDs, titles, and text excerpts.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            query: { type: 'string' },
            spaceId: { type: 'string' },
            limit: { type: 'number' },
          },
          required: ['query'],
        }),
        execute: async ({ query, spaceId, limit = 10 }: any) => {
          try {
            let q = db
              .selectFrom('pages')
              .select([
                'id',
                'title',
                'slugId',
                'spaceId',
              ])
              .select(
                sql<string>`substring(text_content, 1, 300)`.as('excerpt'),
              )
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null);

            if (query) {
              q = q.where((eb) =>
                eb.or([
                  eb('title', 'ilike', `%${query}%`),
                  eb('textContent', 'ilike', `%${query}%`),
                ]),
              );
            }

            if (spaceId) {
              q = q.where('spaceId', '=', spaceId);
            }

            q = q.orderBy('updatedAt', 'desc').limit(Math.min(limit, 20));

            const results = await q.execute();
            return JSON.stringify(results);
          } catch (err: any) {
            logger.error(`search_pages tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      get_page: dynamicTool({
        description: 'Get the full content of a page by its ID.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            pageId: { type: 'string' },
          },
          required: ['pageId'],
        }),
        execute: async ({ pageId }: any) => {
          try {
            const page = await db
              .selectFrom('pages')
              .select([
                'id',
                'title',
                'slugId',
                'textContent',
                'spaceId',
                'createdAt',
                'updatedAt',
              ])
              .where('id', '=', pageId)
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .executeTakeFirst();

            if (!page) {
              return JSON.stringify({ error: 'Page not found' });
            }

            return JSON.stringify(page);
          } catch (err: any) {
            logger.error(`get_page tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      create_page: dynamicTool({
        description: 'Create a new page in a space.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            spaceId: { type: 'string' },
            title: { type: 'string' },
            content: { type: 'string' },
            parentPageId: { type: 'string' },
          },
          required: ['spaceId', 'title'],
        }),
        execute: async ({
          spaceId,
          title,
          content,
          parentPageId,
        }: any) => {
          try {
            const pageId = uuid7();
            const slugId = generateSlugId();

            const page = {
              id: pageId,
              workspaceId,
              spaceId,
              title,
              slugId,
              textContent: content || '',
              parentPageId: parentPageId || null,
              position: null,
            };

            const result = await db
              .insertInto('pages')
              .values(page as any)
              .returningAll()
              .executeTakeFirst();

            return JSON.stringify({ success: true, page: result });
          } catch (err: any) {
            logger.error(`create_page tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      update_page: dynamicTool({
        description: 'Update the title or content of an existing page.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            pageId: { type: 'string' },
            title: { type: 'string' },
            content: { type: 'string' },
          },
          required: ['pageId'],
        }),
        execute: async ({ pageId, title, content }: any) => {
          try {
            const existing = await db
              .selectFrom('pages')
              .select(['id'])
              .where('id', '=', pageId)
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .executeTakeFirst();

            if (!existing) {
              return JSON.stringify({ error: 'Page not found' });
            }

            const updates: Record<string, any> = { updatedAt: new Date() };
            if (title !== undefined) updates.title = title;
            if (content !== undefined) updates.textContent = content;

            await db
              .updateTable('pages')
              .set(updates)
              .where('id', '=', pageId)
              .execute();

            return JSON.stringify({ success: true });
          } catch (err: any) {
            logger.error(`update_page tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      list_pages: dynamicTool({
        description:
          'List pages in the workspace, optionally filtered by space.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            spaceId: { type: 'string' },
            limit: { type: 'number' },
            offset: { type: 'number' },
          },
        }),
        execute: async ({ spaceId, limit = 20, offset = 0 }: any) => {
          try {
            let q = db
              .selectFrom('pages')
              .select([
                'id',
                'title',
                'slugId',
                'spaceId',
                'createdAt',
                'updatedAt',
              ])
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null);

            if (spaceId) {
              q = q.where('spaceId', '=', spaceId);
            }

            q = q
              .orderBy('updatedAt', 'desc')
              .limit(Math.min(limit, 50))
              .offset(offset);

            const results = await q.execute();
            return JSON.stringify(results);
          } catch (err: any) {
            logger.error(`list_pages tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      list_child_pages: dynamicTool({
        description: 'List child pages under a parent page.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            parentPageId: { type: 'string' },
          },
          required: ['parentPageId'],
        }),
        execute: async ({ parentPageId }: any) => {
          try {
            const results = await db
              .selectFrom('pages')
              .select(['id', 'title', 'slugId', 'createdAt'])
              .where('parentPageId', '=', parentPageId)
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .orderBy('position', 'asc')
              .execute();

            return JSON.stringify(results);
          } catch (err: any) {
            logger.error(`list_child_pages tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      duplicate_page: dynamicTool({
        description: 'Duplicate a page.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            pageId: { type: 'string' },
          },
          required: ['pageId'],
        }),
        execute: async ({ pageId }: any) => {
          try {
            const page = await db
              .selectFrom('pages')
              .selectAll()
              .where('id', '=', pageId)
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .executeTakeFirst();

            if (!page) {
              return JSON.stringify({ error: 'Page not found' });
            }

            const newId = uuid7();
            const newSlugId = generateSlugId();

            const newPage = {
              id: newId,
              workspaceId: page.workspaceId,
              spaceId: page.spaceId,
              title: `${page.title} (Copy)`,
              slugId: newSlugId,
              textContent: page.textContent,
              parentPageId: page.parentPageId,
              position: null,
            };

            await db.insertInto('pages').values(newPage as any).execute();

            return JSON.stringify({ success: true, pageId: newId });
          } catch (err: any) {
            logger.error(`duplicate_page tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      copy_page_to_space: dynamicTool({
        description: 'Copy a page to a different space.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            pageId: { type: 'string' },
            targetSpaceId: { type: 'string' },
          },
          required: ['pageId', 'targetSpaceId'],
        }),
        execute: async ({ pageId, targetSpaceId }: any) => {
          try {
            const page = await db
              .selectFrom('pages')
              .selectAll()
              .where('id', '=', pageId)
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .executeTakeFirst();

            if (!page) {
              return JSON.stringify({ error: 'Page not found' });
            }

            const newId = uuid7();
            const newSlugId = generateSlugId();

            await db
              .insertInto('pages')
              .values({
                id: newId,
                workspaceId,
                spaceId: targetSpaceId,
                title: page.title,
                slugId: newSlugId,
                textContent: page.textContent,
                position: null,
              } as any)
              .execute();

            return JSON.stringify({ success: true, pageId: newId });
          } catch (err: any) {
            logger.error(`copy_page_to_space tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      move_page: dynamicTool({
        description: 'Move a page to a different parent page.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            pageId: { type: 'string' },
            newParentPageId: { type: 'string' },
          },
          required: ['pageId', 'newParentPageId'],
        }),
        execute: async ({ pageId, newParentPageId }: any) => {
          try {
            await db
              .updateTable('pages')
              .set({
                parentPageId: newParentPageId,
                updatedAt: new Date(),
              })
              .where('id', '=', pageId)
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .execute();

            return JSON.stringify({ success: true });
          } catch (err: any) {
            logger.error(`move_page tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      move_page_to_space: dynamicTool({
        description: 'Move a page to a different space.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            pageId: { type: 'string' },
            targetSpaceId: { type: 'string' },
          },
          required: ['pageId', 'targetSpaceId'],
        }),
        execute: async ({ pageId, targetSpaceId }: any) => {
          try {
            await db
              .updateTable('pages')
              .set({ spaceId: targetSpaceId, updatedAt: new Date() })
              .where('id', '=', pageId)
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .execute();

            return JSON.stringify({ success: true });
          } catch (err: any) {
            logger.error(`move_page_to_space tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      get_space: dynamicTool({
        description: 'Get information about a space.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            spaceId: { type: 'string' },
          },
          required: ['spaceId'],
        }),
        execute: async ({ spaceId }: any) => {
          try {
            const space = await db
              .selectFrom('spaces')
              .select([
                'id',
                'name',
                'slug',
                'description',
                'createdAt',
              ])
              .where('id', '=', spaceId)
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .executeTakeFirst();

            if (!space) {
              return JSON.stringify({ error: 'Space not found' });
            }

            return JSON.stringify(space);
          } catch (err: any) {
            logger.error(`get_space tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      list_spaces: dynamicTool({
        description: 'List all spaces in the workspace.',
        inputSchema: jsonSchema({ type: 'object', properties: {} }),
        execute: async () => {
          try {
            const spaces = await db
              .selectFrom('spaces')
              .select([
                'id',
                'name',
                'slug',
                'description',
                'createdAt',
              ])
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .orderBy('name', 'asc')
              .execute();

            return JSON.stringify(spaces);
          } catch (err: any) {
            logger.error(`list_spaces tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      create_space: dynamicTool({
        description: 'Create a new space.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
          },
          required: ['name'],
        }),
        execute: async ({ name, description }: any) => {
          try {
            const slug = name
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '');
            const spaceId = uuid7();

            const space = {
              id: spaceId,
              workspaceId,
              name,
              slug,
              description: description || null,
            };

            await db.insertInto('spaces').values(space as any).execute();

            return JSON.stringify({ success: true, spaceId });
          } catch (err: any) {
            logger.error(`create_space tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      update_space: dynamicTool({
        description: 'Update a space name or description.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            spaceId: { type: 'string' },
            name: { type: 'string' },
            description: { type: 'string' },
          },
          required: ['spaceId'],
        }),
        execute: async ({ spaceId, name, description }: any) => {
          try {
            const updates: Record<string, any> = { updatedAt: new Date() };
            if (name !== undefined) updates.name = name;
            if (description !== undefined)
              updates.description = description;

            await db
              .updateTable('spaces')
              .set(updates)
              .where('id', '=', spaceId)
              .where('workspaceId', '=', workspaceId)
              .execute();

            return JSON.stringify({ success: true });
          } catch (err: any) {
            logger.error(`update_space tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      get_comments: dynamicTool({
        description: 'Get comments on a page.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            pageId: { type: 'string' },
          },
          required: ['pageId'],
        }),
        execute: async ({ pageId }: any) => {
          try {
            const comments = await db
              .selectFrom('comments')
              .select([
                'id',
                'content',
                'creatorId',
                'createdAt',
                'resolvedAt',
              ])
              .where('pageId', '=', pageId)
              .where('deletedAt', 'is', null)
              .orderBy('createdAt', 'desc')
              .limit(20)
              .execute();

            return JSON.stringify(comments);
          } catch (err: any) {
            logger.error(`get_comments tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      create_comment: dynamicTool({
        description: 'Add a comment to a page.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            pageId: { type: 'string' },
            spaceId: { type: 'string' },
            content: { type: 'string' },
          },
          required: ['pageId', 'spaceId', 'content'],
        }),
        execute: async ({ pageId, spaceId, content }: any) => {
          try {
            const commentId = uuid7();

            await db
              .insertInto('comments')
              .values({
                id: commentId,
                pageId,
                spaceId,
                workspaceId,
                content: JSON.stringify({
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: content }],
                    },
                  ],
                }),
              } as any)
              .execute();

            return JSON.stringify({ success: true, commentId });
          } catch (err: any) {
            logger.error(`create_comment tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      update_comment: dynamicTool({
        description: 'Update a comment.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            commentId: { type: 'string' },
            content: { type: 'string' },
          },
          required: ['commentId', 'content'],
        }),
        execute: async ({ commentId, content }: any) => {
          try {
            await db
              .updateTable('comments')
              .set({
                content: JSON.stringify({
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: content }],
                    },
                  ],
                }),
                updatedAt: new Date(),
              })
              .where('id', '=', commentId)
              .where('workspaceId', '=', workspaceId)
              .execute();

            return JSON.stringify({ success: true });
          } catch (err: any) {
            logger.error(`update_comment tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      search_attachments: dynamicTool({
        description: 'Search for attachments in the workspace.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            query: { type: 'string' },
            limit: { type: 'number' },
          },
        }),
        execute: async ({ query, limit = 10 }: any) => {
          try {
            let q = db
              .selectFrom('attachments')
              .select([
                'id',
                'fileName',
                'fileExt',
                'mimeType',
                'fileSize',
                'createdAt',
              ])
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null);

            if (query) {
              q = q.where('fileName', 'ilike', `%${query}%`);
            }

            q = q
              .orderBy('createdAt', 'desc')
              .limit(Math.min(limit, 20));

            const results = await q.execute();
            return JSON.stringify(results);
          } catch (err: any) {
            logger.error(`search_attachments tool error: ${err.message}`);
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      list_workspace_members: dynamicTool({
        description: 'List members of the workspace.',
        inputSchema: jsonSchema({
          type: 'object',
          properties: {
            limit: { type: 'number' },
          },
        }),
        execute: async ({ limit = 20 }: any) => {
          try {
            const members = await db
              .selectFrom('users')
              .select([
                'id',
                'name',
                'email',
                'avatarUrl',
                'role',
              ])
              .where('workspaceId', '=', workspaceId)
              .where('deletedAt', 'is', null)
              .limit(Math.min(limit, 50))
              .execute();

            return JSON.stringify(members);
          } catch (err: any) {
            logger.error(
              `list_workspace_members tool error: ${err.message}`,
            );
            return JSON.stringify({ error: err.message });
          }
        },
      }),

      get_current_user: dynamicTool({
        description:
          'Get information about the current authenticated user.',
        inputSchema: jsonSchema({ type: 'object', properties: {} }),
        execute: async () => {
          return JSON.stringify({
            note: 'Current user information available via API context',
          });
        },
      }),
    };
  }

  private requireAiChat(workspace: Workspace): void {
    if (this.env.isCloud()) return;

    const settings = (workspace.settings ?? {}) as Record<string, any>;
    const aiChatEnabled = settings?.ai?.chat ?? false;

    if (!aiChatEnabled) {
      const licenseKey = workspace.licenseKey;
      if (
        !this.licenseCheck.hasFeature(licenseKey, Feature.AI)
      ) {
        throw new ForbiddenException(
          'AI features require a valid enterprise license',
        );
      }
    }
  }
}

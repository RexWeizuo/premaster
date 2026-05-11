import {
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { LicenseCheckService } from '../../integrations/environment/license-check.service';
import { Feature } from '../../common/features';
import { Workspace, User } from '@docmost/db/types/entity.types';
import { sql } from 'kysely';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
}

export interface McpToolCallResult {
  content: Array<{
    type: 'text';
    text: string;
  }>;
  isError?: boolean;
}

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly env: EnvironmentService,
    private readonly licenseCheck: LicenseCheckService,
  ) {}

  isMcpEnabled(workspace: Workspace): boolean {
    if (this.env.isCloud()) return true;
    const settings = (workspace.settings ?? {}) as Record<string, any>;
    return settings?.ai?.mcp ?? false;
  }

  requireMcp(workspace: Workspace): void {
    if (!this.isMcpEnabled(workspace)) {
      if (!this.licenseCheck.hasFeature(workspace.licenseKey, Feature.MCP)) {
        throw new ForbiddenException('MCP features require a valid enterprise license');
      }
    }
  }

  getToolDefinitions(): McpToolDefinition[] {
    return [
      {
        name: 'search_pages',
        description: 'Search for pages in the workspace by title or content. Returns matching pages with their IDs, titles, and text excerpts.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'The search query' },
            spaceId: { type: 'string', description: 'Optional space ID to filter by' },
            limit: { type: 'number', description: 'Maximum number of results (default: 10)' },
          },
          required: ['query'],
        },
      },
      {
        name: 'get_page',
        description: 'Get the full content of a page by its ID.',
        inputSchema: {
          type: 'object',
          properties: {
            pageId: { type: 'string', description: 'The page ID' },
          },
          required: ['pageId'],
        },
      },
      {
        name: 'create_page',
        description: 'Create a new page in a space.',
        inputSchema: {
          type: 'object',
          properties: {
            spaceId: { type: 'string', description: 'The space ID' },
            title: { type: 'string', description: 'The page title' },
            content: { type: 'string', description: 'The page content (markdown or plain text)' },
            parentPageId: { type: 'string', description: 'Optional parent page ID' },
          },
          required: ['spaceId', 'title'],
        },
      },
      {
        name: 'update_page',
        description: 'Update the title or content of an existing page.',
        inputSchema: {
          type: 'object',
          properties: {
            pageId: { type: 'string', description: 'The page ID' },
            title: { type: 'string', description: 'New title' },
            content: { type: 'string', description: 'New content' },
          },
          required: ['pageId'],
        },
      },
      {
        name: 'list_pages',
        description: 'List pages in the workspace, optionally filtered by space.',
        inputSchema: {
          type: 'object',
          properties: {
            spaceId: { type: 'string', description: 'Optional space ID to filter by' },
            limit: { type: 'number', description: 'Maximum number of results (default: 20)' },
            offset: { type: 'number', description: 'Offset for pagination' },
          },
        },
      },
      {
        name: 'list_child_pages',
        description: 'List child pages under a parent page.',
        inputSchema: {
          type: 'object',
          properties: {
            parentPageId: { type: 'string', description: 'The parent page ID' },
          },
          required: ['parentPageId'],
        },
      },
      {
        name: 'duplicate_page',
        description: 'Duplicate a page.',
        inputSchema: {
          type: 'object',
          properties: {
            pageId: { type: 'string', description: 'The page ID to duplicate' },
          },
          required: ['pageId'],
        },
      },
      {
        name: 'copy_page_to_space',
        description: 'Copy a page to a different space.',
        inputSchema: {
          type: 'object',
          properties: {
            pageId: { type: 'string', description: 'The page ID' },
            targetSpaceId: { type: 'string', description: 'The target space ID' },
          },
          required: ['pageId', 'targetSpaceId'],
        },
      },
      {
        name: 'move_page',
        description: 'Move a page to a different parent page.',
        inputSchema: {
          type: 'object',
          properties: {
            pageId: { type: 'string', description: 'The page ID' },
            newParentPageId: { type: 'string', description: 'The new parent page ID' },
          },
          required: ['pageId', 'newParentPageId'],
        },
      },
      {
        name: 'move_page_to_space',
        description: 'Move a page to a different space.',
        inputSchema: {
          type: 'object',
          properties: {
            pageId: { type: 'string', description: 'The page ID' },
            targetSpaceId: { type: 'string', description: 'The target space ID' },
          },
          required: ['pageId', 'targetSpaceId'],
        },
      },
      {
        name: 'get_space',
        description: 'Get information about a space.',
        inputSchema: {
          type: 'object',
          properties: {
            spaceId: { type: 'string', description: 'The space ID' },
          },
          required: ['spaceId'],
        },
      },
      {
        name: 'list_spaces',
        description: 'List all spaces in the workspace.',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'create_space',
        description: 'Create a new space.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'The space name' },
            description: { type: 'string', description: 'Optional description' },
          },
          required: ['name'],
        },
      },
      {
        name: 'update_space',
        description: 'Update a space name or description.',
        inputSchema: {
          type: 'object',
          properties: {
            spaceId: { type: 'string', description: 'The space ID' },
            name: { type: 'string', description: 'New name' },
            description: { type: 'string', description: 'New description' },
          },
          required: ['spaceId'],
        },
      },
      {
        name: 'get_comments',
        description: 'Get comments on a page.',
        inputSchema: {
          type: 'object',
          properties: {
            pageId: { type: 'string', description: 'The page ID' },
          },
          required: ['pageId'],
        },
      },
      {
        name: 'create_comment',
        description: 'Add a comment to a page.',
        inputSchema: {
          type: 'object',
          properties: {
            pageId: { type: 'string', description: 'The page ID' },
            spaceId: { type: 'string', description: 'The space ID' },
            content: { type: 'string', description: 'The comment text' },
          },
          required: ['pageId', 'spaceId', 'content'],
        },
      },
      {
        name: 'update_comment',
        description: 'Update a comment.',
        inputSchema: {
          type: 'object',
          properties: {
            commentId: { type: 'string', description: 'The comment ID' },
            content: { type: 'string', description: 'The new comment text' },
          },
          required: ['commentId', 'content'],
        },
      },
      {
        name: 'search_attachments',
        description: 'Search for attachments in the workspace.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query for file name' },
            limit: { type: 'number', description: 'Maximum number of results (default: 10)' },
          },
        },
      },
      {
        name: 'list_workspace_members',
        description: 'List members of the workspace.',
        inputSchema: {
          type: 'object',
          properties: {
            limit: { type: 'number', description: 'Maximum number of results (default: 20)' },
          },
        },
      },
      {
        name: 'get_current_user',
        description: 'Get information about the current authenticated user.',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
    ];
  }

  async callTool(
    name: string,
    args: Record<string, any>,
    workspaceId: string,
  ): Promise<McpToolCallResult> {
    try {
      switch (name) {
        case 'search_pages': {
          let q = this.db
            .selectFrom('pages')
            .select(['id', 'title', 'slugId', 'spaceId'])
            .select(sql<string>`substring(text_content, 1, 300)`.as('excerpt'))
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null);

          if (args.query) {
            q = q.where((eb) =>
              eb.or([
                eb('title', 'ilike', `%${args.query}%`),
                eb('textContent', 'ilike', `%${args.query}%`),
              ]),
            );
          }
          if (args.spaceId) q = q.where('spaceId', '=', args.spaceId);

          const results = await q
            .orderBy('updatedAt', 'desc')
            .limit(Math.min(args.limit || 10, 20))
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify(results) }] };
        }

        case 'get_page': {
          const page = await this.db
            .selectFrom('pages')
            .select(['id', 'title', 'slugId', 'textContent', 'spaceId', 'createdAt', 'updatedAt'])
            .where('id', '=', args.pageId)
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null)
            .executeTakeFirst();

          if (!page) return { content: [{ type: 'text', text: JSON.stringify({ error: 'Page not found' }) }], isError: true };
          return { content: [{ type: 'text', text: JSON.stringify(page) }] };
        }

        case 'create_page': {
          const { v7: uuid7 } = require('uuid');
          const { generateSlugId } = require('../../common/helpers');
          const pageId = uuid7();
          const slugId = generateSlugId();

          await this.db
            .insertInto('pages')
            .values({
              id: pageId,
              workspaceId,
              spaceId: args.spaceId,
              title: args.title,
              slugId,
              textContent: args.content || '',
              parentPageId: args.parentPageId || null,
            } as any)
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify({ success: true, pageId }) }] };
        }

        case 'update_page': {
          const existing = await this.db
            .selectFrom('pages')
            .select(['id'])
            .where('id', '=', args.pageId)
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null)
            .executeTakeFirst();

          if (!existing) return { content: [{ type: 'text', text: JSON.stringify({ error: 'Page not found' }) }], isError: true };

          const updates: Record<string, any> = { updatedAt: new Date() };
          if (args.title !== undefined) updates.title = args.title;
          if (args.content !== undefined) updates.textContent = args.content;

          await this.db.updateTable('pages').set(updates).where('id', '=', args.pageId).execute();
          return { content: [{ type: 'text', text: JSON.stringify({ success: true }) }] };
        }

        case 'list_pages': {
          let q = this.db
            .selectFrom('pages')
            .select(['id', 'title', 'slugId', 'spaceId', 'createdAt', 'updatedAt'])
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null);

          if (args.spaceId) q = q.where('spaceId', '=', args.spaceId);

          const results = await q
            .orderBy('updatedAt', 'desc')
            .limit(Math.min(args.limit || 20, 50))
            .offset(args.offset || 0)
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify(results) }] };
        }

        case 'list_child_pages': {
          const results = await this.db
            .selectFrom('pages')
            .select(['id', 'title', 'slugId', 'createdAt'])
            .where('parentPageId', '=', args.parentPageId)
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null)
            .orderBy('position', 'asc')
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify(results) }] };
        }

        case 'duplicate_page': {
          const page = await this.db
            .selectFrom('pages')
            .selectAll()
            .where('id', '=', args.pageId)
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null)
            .executeTakeFirst();

          if (!page) return { content: [{ type: 'text', text: JSON.stringify({ error: 'Page not found' }) }], isError: true };

          const { v7: uuid7 } = require('uuid');
          const { generateSlugId } = require('../../common/helpers');
          const newId = uuid7();

          await this.db
            .insertInto('pages')
            .values({
              id: newId,
              workspaceId: page.workspaceId,
              spaceId: page.spaceId,
              title: `${page.title} (Copy)`,
              slugId: generateSlugId(),
              textContent: page.textContent,
              parentPageId: page.parentPageId,
            } as any)
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify({ success: true, pageId: newId }) }] };
        }

        case 'get_space': {
          const space = await this.db
            .selectFrom('spaces')
            .select(['id', 'name', 'slug', 'description', 'createdAt'])
            .where('id', '=', args.spaceId)
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null)
            .executeTakeFirst();

          if (!space) return { content: [{ type: 'text', text: JSON.stringify({ error: 'Space not found' }) }], isError: true };
          return { content: [{ type: 'text', text: JSON.stringify(space) }] };
        }

        case 'list_spaces': {
          const spaces = await this.db
            .selectFrom('spaces')
            .select(['id', 'name', 'slug', 'description', 'createdAt'])
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null)
            .orderBy('name', 'asc')
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify(spaces) }] };
        }

        case 'create_space': {
          const { v7: uuid7 } = require('uuid');
          const spaceId = uuid7();
          const slug = args.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');

          await this.db
            .insertInto('spaces')
            .values({
              id: spaceId,
              workspaceId,
              name: args.name,
              slug,
              description: args.description || null,
            } as any)
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify({ success: true, spaceId }) }] };
        }

        case 'update_space': {
          const updates: Record<string, any> = { updatedAt: new Date() };
          if (args.name !== undefined) updates.name = args.name;
          if (args.description !== undefined) updates.description = args.description;

          await this.db
            .updateTable('spaces')
            .set(updates)
            .where('id', '=', args.spaceId)
            .where('workspaceId', '=', workspaceId)
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify({ success: true }) }] };
        }

        case 'get_comments': {
          const comments = await this.db
            .selectFrom('comments')
            .select(['id', 'content', 'creatorId', 'createdAt', 'resolvedAt'])
            .where('pageId', '=', args.pageId)
            .where('deletedAt', 'is', null)
            .orderBy('createdAt', 'desc')
            .limit(20)
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify(comments) }] };
        }

        case 'create_comment': {
          const { v7: uuid7 } = require('uuid');
          const commentId = uuid7();

          await this.db
            .insertInto('comments')
            .values({
              id: commentId,
              pageId: args.pageId,
              spaceId: args.spaceId,
              workspaceId,
              content: JSON.stringify({
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: args.content }] }],
              }),
            } as any)
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify({ success: true, commentId }) }] };
        }

        case 'update_comment': {
          await this.db
            .updateTable('comments')
            .set({
              content: JSON.stringify({
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: args.content }] }],
              }),
              updatedAt: new Date(),
            })
            .where('id', '=', args.commentId)
            .where('workspaceId', '=', workspaceId)
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify({ success: true }) }] };
        }

        case 'search_attachments': {
          let q = this.db
            .selectFrom('attachments')
            .select(['id', 'fileName', 'fileExt', 'mimeType', 'fileSize', 'createdAt'])
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null);

          if (args.query) q = q.where('fileName', 'ilike', `%${args.query}%`);

          const results = await q
            .orderBy('createdAt', 'desc')
            .limit(Math.min(args.limit || 10, 20))
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify(results) }] };
        }

        case 'list_workspace_members': {
          const members = await this.db
            .selectFrom('users')
            .select(['id', 'name', 'email', 'avatarUrl', 'role'])
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null)
            .limit(Math.min(args.limit || 20, 50))
            .execute();

          return { content: [{ type: 'text', text: JSON.stringify(members) }] };
        }

        case 'get_current_user': {
          return { content: [{ type: 'text', text: JSON.stringify({ note: 'User available through MCP authentication context' }) }] };
        }

        default:
          return {
            content: [{ type: 'text', text: JSON.stringify({ error: `Unknown tool: ${name}` }) }],
            isError: true,
          };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`MCP tool ${name} error: ${msg}`);
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: msg }) }],
        isError: true,
      };
    }
  }
}

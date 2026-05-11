import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { AiProviderService } from '../ai-provider.service';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import { LicenseCheckService } from '../../../integrations/environment/license-check.service';
import { Feature } from '../../../common/features';
import { Workspace } from '@docmost/db/types/entity.types';
import { AiAnswersDto } from './dto/ai-answers.dto';
import { ModelMessage } from 'ai';
import { sql } from 'kysely';

interface SearchSource {
  pageId: string;
  title: string;
  slugId: string;
  spaceSlug: string;
  similarity: number;
  distance: number;
  chunkIndex: number;
  excerpt: string;
}

@Injectable()
export class AiAnswersService {
  private readonly logger = new Logger(AiAnswersService.name);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly aiProvider: AiProviderService,
    private readonly env: EnvironmentService,
    private readonly licenseCheck: LicenseCheckService,
  ) {}

  async *searchAndAnswer(
    dto: AiAnswersDto,
    workspace: Workspace,
  ): AsyncGenerator<{ content?: string; sources?: SearchSource[] }> {
    this.requireAiSearch(workspace);

    // Step 1: Generate embedding for the query
    let queryEmbedding: number[];
    try {
      queryEmbedding = await this.aiProvider.generateEmbedding(dto.query);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`Failed to generate query embedding: ${msg}`);
      yield {
        content:
          'Failed to process search query. Please ensure AI embedding is configured.',
      };
      return;
    }

    // Step 2: Search for similar pages using pgvector cosine similarity
    const sources = await this.semanticSearch(
      queryEmbedding,
      workspace.id,
      dto.spaceId,
      dto.limit || 10,
    );

    if (sources.length === 0) {
      yield { content: 'No relevant information found in the workspace.' };
      yield { sources: [] };
      return;
    }

    yield { sources };

    // Step 3: Build context from retrieved pages
    const pageContents = await this.buildContext(sources);
    const contextText = pageContents
      .map((p, i) => `[Source ${i + 1}: "${p.title}"]\n${p.excerpt}`)
      .join('\n\n');

    // Step 4: Generate answer using AI
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: `Based on the following workspace content, answer the question. Include relevant source citations.\n\n${contextText}\n\nQuestion: ${dto.query}\n\nAnswer:`,
      },
    ];

    try {
      const result = this.aiProvider.streamText(messages, {
        maxTokens: 2000,
        temperature: 0.3,
      });

      for await (const chunk of result.fullStream) {
        if (chunk.type === 'text-delta') {
          yield { content: chunk.text };
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`AI search answer stream error: ${msg}`);
      yield { content: 'Failed to generate answer. Please try again.' };
    }
  }

  private async semanticSearch(
    embedding: number[],
    workspaceId: string,
    spaceId?: string,
    limit = 10,
  ): Promise<SearchSource[]> {
    try {
      const embeddingStr = `[${embedding.join(',')}]`;
      const vectorLiteral = sql.raw(`'${embeddingStr}'::vector`);

      const spaceFilter = spaceId
        ? sql`AND pe.space_id = ${spaceId}`
        : sql``;

      const result = await sql`
        WITH ranked AS (
          SELECT
            pe.page_id,
            pe.chunk_index,
            pe.chunk_start,
            pe.chunk_length,
            pe.metadata,
            1 - (pe.embedding <=> ${vectorLiteral}) AS similarity,
            pe.embedding <=> ${vectorLiteral} AS distance,
            p.title,
            p.slug_id,
            p.space_id,
            s.slug AS space_slug,
            substring(p.text_content, pe.chunk_start::int + 1, pe.chunk_length::int) AS excerpt
          FROM page_embeddings pe
          JOIN pages p ON p.id = pe.page_id
          JOIN spaces s ON s.id = p.space_id
          WHERE pe.workspace_id = ${workspaceId}
            AND pe.deleted_at IS NULL
            AND p.deleted_at IS NULL
            ${spaceFilter}
          ORDER BY pe.embedding <=> ${vectorLiteral}
          LIMIT ${limit * 3}
        )
        SELECT DISTINCT ON (page_id) *
        FROM ranked
        ORDER BY page_id, distance ASC
        LIMIT ${limit}
      `.execute(this.db as any);

      const rows = result.rows as any[];

      const sources: SearchSource[] = rows.map((row: any) => ({
        pageId: row.page_id,
        title: row.title || 'Untitled',
        slugId: row.slug_id,
        spaceSlug: row.space_slug || '',
        similarity: parseFloat(row.similarity),
        distance: parseFloat(row.distance),
        chunkIndex: row.chunk_index || 0,
        excerpt: (row.excerpt || '').slice(0, 500),
      }));

      return sources;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`Semantic search error: ${msg}`);
      return [];
    }
  }

  private async buildContext(
    sources: SearchSource[],
  ): Promise<Array<{ title: string; excerpt: string }>> {
    const pageIds = sources.map((s) => s.pageId);
    const uniqueIds = [...new Set(pageIds)];

    if (uniqueIds.length === 0) return [];

    const pages = await this.db
      .selectFrom('pages')
      .select(['id', 'title', 'textContent'])
      .where('id', 'in', uniqueIds)
      .execute();

    return pages.map((page) => {
      const source = sources.find((s) => s.pageId === page.id);
      const excerpt =
        source?.excerpt || (page.textContent || '').slice(0, 500);
      return {
        title: page.title || 'Untitled',
        excerpt,
      };
    });
  }

  private requireAiSearch(workspace: Workspace): void {
    if (this.env.isCloud()) return;

    const settings = (workspace.settings ?? {}) as Record<string, any>;
    const aiSearchEnabled = settings?.ai?.search ?? false;

    if (!aiSearchEnabled) {
      const licenseKey = workspace.licenseKey;
      if (!this.licenseCheck.hasFeature(licenseKey, Feature.AI)) {
        throw new ForbiddenException(
          'AI search features require a valid enterprise license',
        );
      }
    }
  }
}

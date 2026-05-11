import { Injectable, Logger } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { AiProviderService } from '../ai-provider.service';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import { QueueJob, QueueName } from '../../../integrations/queue/constants';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';

interface PageEmbeddingRow {
  id: string;
  page_id: string;
  space_id: string;
  workspace_id: string;
  model_name: string;
  model_dimensions: number;
  embedding: number[];
  chunk_index: number;
  chunk_start: number;
  chunk_length: number;
}

@Processor(QueueName.AI_QUEUE)
@Injectable()
export class AiQueueProcessor extends WorkerHost {
  private readonly logger = new Logger(AiQueueProcessor.name);

  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly aiProvider: AiProviderService,
    private readonly env: EnvironmentService,
    @InjectQueue(QueueName.AI_QUEUE) private aiQueue: Queue,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (!this.aiProvider.isConfigured()) {
      this.logger.warn('AI not configured, skipping job');
      return;
    }

    try {
      switch (job.name) {
        case QueueJob.PAGE_CREATED:
        case QueueJob.PAGE_CONTENT_UPDATED:
        case QueueJob.GENERATE_PAGE_EMBEDDINGS:
          await this.handleGeneratePageEmbeddings(job.data);
          break;

        case QueueJob.PAGE_DELETED:
        case QueueJob.DELETE_PAGE_EMBEDDINGS:
          await this.handleDeletePageEmbeddings(job.data);
          break;

        case QueueJob.WORKSPACE_CREATE_EMBEDDINGS:
          await this.handleWorkspaceCreateEmbeddings(job.data);
          break;

        case QueueJob.WORKSPACE_DELETE_EMBEDDINGS:
          await this.handleWorkspaceDeleteEmbeddings(job.data);
          break;

        case QueueJob.PAGE_SOFT_DELETED:
          // Soft-deleted pages keep their embeddings for potential restore
          break;

        case QueueJob.PAGE_RESTORED:
          await this.handleGeneratePageEmbeddings(job.data);
          break;

        default:
          this.logger.debug(`Unhandled AI queue job: ${job.name}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`AI queue job ${job.name} failed: ${msg}`);
      throw err;
    }
  }

  private async handleGeneratePageEmbeddings(data: {
    pageIds: string[];
    workspaceId: string;
  }) {
    const { pageIds, workspaceId } = data;
    if (!pageIds?.length) return;

    const modelName = this.env.getAiEmbeddingModel() || 'text-embedding-3-small';
    const modelDimensions = this.aiProvider.getEmbeddingDimensions();
    const supportsMrl = this.aiProvider.getEmbeddingSupportsMrl();

    const pages = await this.db
      .selectFrom('pages')
      .select(['id', 'spaceId', 'textContent', 'workspaceId'])
      .where('id', 'in', pageIds)
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .execute();

    for (const page of pages) {
      const textContent = page.textContent;
      if (!textContent || textContent.trim().length === 0) {
        continue;
      }

      // Delete existing embeddings for this page
      await this.db
        .deleteFrom('pageEmbeddings' as any)
        .where('pageId', '=', page.id)
        .execute();

      // Split text into chunks
      const chunks = this.chunkText(textContent, 1000, 200);

      const embeddings: number[][] = [];
      for (let i = 0; i < chunks.length; i += 20) {
        const batch = chunks.slice(i, i + 20);
        const batchEmbeddings = await this.aiProvider.generateEmbeddings(
          batch,
          modelName,
        );
        embeddings.push(...batchEmbeddings);
      }

      // Insert embeddings
      for (let i = 0; i < chunks.length; i++) {
        const chunkStart =
          textContent.indexOf(chunks[i]);
        const chunkLength = chunks[i].length;

        await this.db
          .insertInto('pageEmbeddings' as any)
          .values({
            pageId: page.id,
            spaceId: page.spaceId,
            workspaceId: page.workspaceId,
            modelName,
            modelDimensions,
            embedding: JSON.stringify(embeddings[i]),
            chunkIndex: i,
            chunkStart: chunkStart >= 0 ? chunkStart : 0,
            chunkLength,
            metadata: JSON.stringify({ generated: new Date().toISOString() }),
          })
          .execute();
      }

      this.logger.debug(
        `Generated ${chunks.length} embeddings for page ${page.id}`,
      );
    }
  }

  private async handleDeletePageEmbeddings(data: {
    pageIds: string[];
    workspaceId: string;
  }) {
    const { pageIds } = data;
    if (!pageIds?.length) return;

    await this.db
      .deleteFrom('pageEmbeddings' as any)
      .where('pageId', 'in', pageIds)
      .execute();
  }

  private async handleWorkspaceCreateEmbeddings(data: {
    workspaceId: string;
  }) {
    const { workspaceId } = data;
    this.logger.log(`Creating embeddings for workspace ${workspaceId}`);

    const pageIdsResult = await this.db
      .selectFrom('pages')
      .select('id')
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .execute();

    const pageIds = pageIdsResult.map((p) => p.id);

    // Process in batches to avoid overloading
    const batchSize = 10;
    for (let i = 0; i < pageIds.length; i += batchSize) {
      const batch = pageIds.slice(i, i + batchSize);
      await this.aiQueue.add(QueueJob.GENERATE_PAGE_EMBEDDINGS, {
        pageIds: batch,
        workspaceId,
      });
    }

    this.logger.log(
      `Queued embeddings generation for ${pageIds.length} pages in workspace ${workspaceId}`,
    );
  }

  private async handleWorkspaceDeleteEmbeddings(data: {
    workspaceId: string;
  }) {
    const { workspaceId } = data;
    await this.db
      .deleteFrom('pageEmbeddings' as any)
      .where('workspaceId', '=', workspaceId)
      .execute();

    this.logger.log(`Deleted all embeddings for workspace ${workspaceId}`);
  }

  private chunkText(
    text: string,
    chunkSize: number,
    overlap: number,
  ): string[] {
    const chunks: string[] = [];
    let start = 0;

    while (start < text.length) {
      let end = start + chunkSize;

      // Try to break at a sentence or paragraph boundary
      if (end < text.length) {
        const searchRegion = text.slice(end - 100, end + 100);
        const sentenceBreak = searchRegion.search(/[.!?]\s+/);
        const paragraphBreak = searchRegion.search(/\n\s*\n/);

        if (paragraphBreak >= 0 && paragraphBreak < 50) {
          end = end - 100 + paragraphBreak + 1;
        } else if (sentenceBreak >= 0 && sentenceBreak < 50) {
          end = end - 100 + sentenceBreak + 2;
        }
      }

      end = Math.min(end, text.length);
      chunks.push(text.slice(start, end).trim());

      start = end - overlap;
      if (start >= text.length) break;
    }

    return chunks.filter((c) => c.length > 0);
  }
}

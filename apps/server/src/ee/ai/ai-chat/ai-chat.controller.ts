import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { FileInterceptor } from '../../../common/interceptors/file.interceptor';
import { AuthUser } from '../../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../../common/decorators/auth-workspace.decorator';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AiChatService } from './ai-chat.service';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import { StorageService } from '../../../integrations/storage/storage.service';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { v7 as uuid7 } from 'uuid';
import {
  getAttachmentFolderPath,
} from '../../../core/attachment/attachment.utils';
import { AttachmentType } from '../../../core/attachment/attachment.constants';
import * as bytes from 'bytes';
import {
  CreateChatDto,
  ListChatsDto,
  ChatInfoDto,
  DeleteChatDto,
  UpdateChatDto,
  SearchChatsDto,
  SendMessageDto,
} from './dto/ai-chat.dto';
import { FastifyRequest, FastifyReply } from 'fastify';

@UseGuards(JwtAuthGuard)
@Controller('ai/chats')
export class AiChatController {
  private readonly logger = new Logger(AiChatController.name);

  constructor(
    private readonly aiChatService: AiChatService,
    private readonly environmentService: EnvironmentService,
    private readonly storageService: StorageService,
    @InjectKysely() private readonly db: KyselyDB,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post('upload')
  @UseInterceptors(FileInterceptor)
  async uploadChatFile(
    @Req() req: any,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
  ) {
    const maxFileSize = bytes(
      this.environmentService.getFileUploadSizeLimit(),
    );

    let file = null;
    try {
      file = await req.file({
        limits: { fileSize: maxFileSize, fields: 3, files: 1 },
      });
    } catch (err: any) {
      if (err?.statusCode === 413) {
        throw new BadRequestException(
          `File too large. Exceeds the ${this.environmentService.getFileUploadSizeLimit()} limit`,
        );
      }
      throw new BadRequestException('Failed to upload file');
    }

    if (!file) {
      throw new BadRequestException('Failed to upload file');
    }

    const chatId = file.fields?.chatId?.value || null;
    const attachmentId = uuid7();
    const fileName = file.filename || 'untitled';
    const fileExt = fileName.split('.').pop()?.toLowerCase() || '';
    const mimeType = file.mimetype || 'application/octet-stream';

    const folderPath = getAttachmentFolderPath(AttachmentType.Chat, workspace.id);
    const filePath = `${folderPath}/${attachmentId}/${fileName}`;

    try {
      await this.storageService.upload(filePath, await file.toBuffer());
    } catch (err: any) {
      this.logger.error(`Failed to store chat file: ${err.message}`);
      throw new BadRequestException('Failed to store file');
    }

    const fileSize = Number(file.fileSize || 0);

    await this.db
      .insertInto('attachments')
      .values({
        id: attachmentId,
        workspaceId: workspace.id,
        creatorId: user.id,
        fileName,
        fileExt,
        filePath,
        fileSize: String(fileSize) as any,
        mimeType,
        aiChatId: chatId,
        type: AttachmentType.Chat,
      } as any)
      .execute();

    return {
      id: attachmentId,
      fileName,
      fileExt,
      fileSize,
      mimeType,
    };
  }

  @HttpCode(HttpStatus.OK)
  @Post('create')
  async createChat(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() _dto: CreateChatDto,
  ) {
    return this.aiChatService.createChat(user, workspace);
  }

  @HttpCode(HttpStatus.OK)
  @Post()
  async listChats(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: ListChatsDto,
  ) {
    return this.aiChatService.listChats(
      user,
      workspace,
      dto.limit,
      dto.cursor,
    );
  }

  @HttpCode(HttpStatus.OK)
  @Post('info')
  async getChatInfo(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: ChatInfoDto,
  ) {
    return this.aiChatService.getChatInfo(dto.chatId, user, workspace);
  }

  @HttpCode(HttpStatus.OK)
  @Post('delete')
  async deleteChat(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: DeleteChatDto,
  ) {
    await this.aiChatService.deleteChat(dto.chatId, user, workspace);
    return { success: true };
  }

  @HttpCode(HttpStatus.OK)
  @Post('update')
  async updateChat(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: UpdateChatDto,
  ) {
    await this.aiChatService.updateChat(dto.chatId, dto.title, user, workspace);
    return { success: true };
  }

  @HttpCode(HttpStatus.OK)
  @Post('search')
  async searchChats(
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: SearchChatsDto,
  ) {
    return this.aiChatService.searchChats(dto.query, user, workspace);
  }

  @HttpCode(HttpStatus.OK)
  @Post('send')
  async sendMessage(
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
    @AuthUser() user: User,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: SendMessageDto,
  ) {
    res.header('Content-Type', 'text/event-stream');
    res.header('Cache-Control', 'no-cache');
    res.header('Connection', 'keep-alive');
    res.header('X-Accel-Buffering', 'no');

    try {
      const generator = this.aiChatService.sendMessage(dto, user, workspace);

      for await (const event of generator) {
        res.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error';
      res.raw.write(`data: ${JSON.stringify({ type: 'error', message: errMsg })}\n\n`);
    }

    res.raw.write('data: [DONE]\n\n');
    res.raw.end();
  }
}

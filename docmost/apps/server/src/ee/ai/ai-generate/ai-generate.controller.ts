import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { AuthWorkspace } from '../../../common/decorators/auth-workspace.decorator';
import { Workspace } from '@docmost/db/types/entity.types';
import { AiGenerateService } from './ai-generate.service';
import { AiGenerateDto } from './dto/ai-generate.dto';
import { FastifyReply } from 'fastify';

@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiGenerateController {
  constructor(private readonly aiGenerateService: AiGenerateService) {}

  @HttpCode(HttpStatus.OK)
  @Post('generate')
  async generate(
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: AiGenerateDto,
  ) {
    return this.aiGenerateService.generate(dto, workspace);
  }

  @HttpCode(HttpStatus.OK)
  @Post('generate/stream')
  async generateStream(
    @Res() res: FastifyReply,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: AiGenerateDto,
  ) {
    res.header('Content-Type', 'text/event-stream');
    res.header('Cache-Control', 'no-cache');
    res.header('Connection', 'keep-alive');
    res.header('X-Accel-Buffering', 'no');

    try {
      const generator = this.aiGenerateService.generateStream(dto, workspace);

      for await (const chunk of generator) {
        res.raw.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error';
      res.raw.write(`data: ${JSON.stringify({ error: errMsg })}\n\n`);
    }

    res.raw.write('data: [DONE]\n\n');
    res.raw.end();
  }
}

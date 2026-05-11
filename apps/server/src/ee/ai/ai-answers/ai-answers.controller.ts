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
import { AiAnswersService } from './ai-answers.service';
import { AiAnswersDto } from './dto/ai-answers.dto';
import { FastifyReply } from 'fastify';

@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiAnswersController {
  constructor(private readonly aiAnswersService: AiAnswersService) {}

  @HttpCode(HttpStatus.OK)
  @Post('answers')
  async searchAnswers(
    @Res() res: FastifyReply,
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: AiAnswersDto,
  ) {
    res.header('Content-Type', 'text/event-stream');
    res.header('Cache-Control', 'no-cache');
    res.header('Connection', 'keep-alive');
    res.header('X-Accel-Buffering', 'no');

    try {
      const generator = this.aiAnswersService.searchAndAnswer(dto, workspace);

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

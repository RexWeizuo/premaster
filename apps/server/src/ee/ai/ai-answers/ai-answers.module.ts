import { Module } from '@nestjs/common';
import { AiAnswersController } from './ai-answers.controller';
import { AiAnswersService } from './ai-answers.service';
import { AiModule } from '../ai.module';

@Module({
  imports: [AiModule],
  controllers: [AiAnswersController],
  providers: [AiAnswersService],
  exports: [AiAnswersService],
})
export class AiAnswersModule {}

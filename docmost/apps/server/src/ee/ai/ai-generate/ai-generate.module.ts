import { Module } from '@nestjs/common';
import { AiGenerateController } from './ai-generate.controller';
import { AiGenerateService } from './ai-generate.service';
import { AiModule } from '../ai.module';

@Module({
  imports: [AiModule],
  controllers: [AiGenerateController],
  providers: [AiGenerateService],
  exports: [AiGenerateService],
})
export class AiGenerateModule {}

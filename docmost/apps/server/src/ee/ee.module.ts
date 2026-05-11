import { Module } from '@nestjs/common';
import { AiModule } from './ai/ai.module';
import { AiChatModule } from './ai/ai-chat/ai-chat.module';
import { AiGenerateModule } from './ai/ai-generate/ai-generate.module';
import { AiAnswersModule } from './ai/ai-answers/ai-answers.module';
import { McpModule } from './mcp/mcp.module';
import { LicenseController } from './licence/license.controller';
import { LicenseService } from './licence/license.service';
import { EnvironmentModule } from '../integrations/environment/environment.module';
import { AiQueueProcessor } from './ai/processors/ai-queue.processor';
import { BullModule } from '@nestjs/bullmq';
import { QueueName } from '../integrations/queue/constants';

@Module({
  imports: [
    EnvironmentModule,
    BullModule.registerQueue({ name: QueueName.AI_QUEUE }),
    AiModule,
    AiChatModule,
    AiGenerateModule,
    AiAnswersModule,
    McpModule,
  ],
  controllers: [LicenseController],
  providers: [LicenseService, AiQueueProcessor],
  exports: [AiModule, LicenseService],
})
export class EeModule {}

import { Module } from '@nestjs/common';
import { AiChatController } from './ai-chat.controller';
import { AiChatService } from './ai-chat.service';
import { AiModule } from '../ai.module';
import { EnvironmentModule } from '../../../integrations/environment/environment.module';
import { StorageModule } from '../../../integrations/storage/storage.module';

@Module({
  imports: [AiModule, EnvironmentModule, StorageModule],
  controllers: [AiChatController],
  providers: [AiChatService],
  exports: [AiChatService],
})
export class AiChatModule {}

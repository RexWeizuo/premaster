import { Module } from "@nestjs/common";
import { AiController } from "./ai.controller";
import { AiService } from "./services/ai.service";
import { AiChatService } from "./services/ai-chat.service";

@Module({
  controllers: [AiController],
  providers: [AiService, AiChatService],
})
export class CoreAiModule {}

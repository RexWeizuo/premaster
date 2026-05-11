import { DynamicModule, Global, Module } from "@nestjs/common";
import { AiDriver } from "./ai.provider";
import { OpenAiProvider } from "./openai.provider";

export const AI_DRIVER = "AI_DRIVER";

@Global()
@Module({})
export class AiModule {
  static forRoot(): DynamicModule {
    const driver = process.env.AI_DRIVER;

    let aiProvider;
    if (driver === "openai" || driver === "openai-compatible") {
      aiProvider = {
        provide: AI_DRIVER,
        useFactory: () =>
          new OpenAiProvider({
            apiKey: process.env.OPENAI_API_KEY ?? "",
            apiUrl: process.env.OPENAI_API_URL ?? "https://api.openai.com/v1",
            model: process.env.AI_COMPLETION_MODEL ?? "gpt-4o",
          }),
      };
    } else {
      // Fallback: use OpenAI-compatible with DeepSeek defaults
      aiProvider = {
        provide: AI_DRIVER,
        useFactory: () =>
          new OpenAiProvider({
            apiKey: process.env.OPENAI_API_KEY ?? "",
            apiUrl:
              process.env.OPENAI_API_URL ?? "https://api.deepseek.com/v1",
            model: process.env.AI_COMPLETION_MODEL ?? "deepseek-chat",
          }),
      };
    }

    return {
      module: AiModule,
      providers: [aiProvider],
      exports: [AI_DRIVER],
    };
  }
}

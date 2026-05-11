import { Injectable, Logger } from '@nestjs/common';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { createOpenAI, OpenAIProvider } from '@ai-sdk/openai';
import { createGoogleGenerativeAI, GoogleGenerativeAIProvider } from '@ai-sdk/google';
import { createOpenAICompatible, OpenAICompatibleProvider } from '@ai-sdk/openai-compatible';
import { createOllama, OllamaProvider } from 'ai-sdk-ollama';
import {
  EmbeddingModel,
  LanguageModel,
  generateText,
  streamText,
  embed,
  embedMany,
  ModelMessage,
  Tool,
} from 'ai';

type AiDriver = 'openai' | 'openai-compatible' | 'gemini' | 'ollama';

@Injectable()
export class AiProviderService {
  private readonly logger = new Logger(AiProviderService.name);
  private provider: OpenAIProvider | GoogleGenerativeAIProvider | OpenAICompatibleProvider | OllamaProvider | null = null;
  private driver: AiDriver | null = null;

  constructor(private readonly env: EnvironmentService) {}

  private getProvider() {
    const driver = this.env.getAiDriver() as AiDriver;
    if (!driver) {
      throw new Error('AI_DRIVER is not configured');
    }

    if (this.provider && this.driver === driver) {
      return { provider: this.provider, driver };
    }

    this.driver = driver;

    switch (driver) {
      case 'openai':
        this.provider = createOpenAI({
          apiKey: this.env.getOpenAiApiKey(),
          baseURL: this.env.getOpenAiApiUrl() || undefined,
        });
        break;
      case 'openai-compatible':
        this.provider = createOpenAICompatible({
          apiKey: this.env.getOpenAiApiKey(),
          baseURL: this.env.getOpenAiApiUrl() || 'http://localhost:11434/v1',
          name: 'openai-compatible',
        });
        break;
      case 'gemini':
        this.provider = createGoogleGenerativeAI({
          apiKey: this.env.getGeminiApiKey(),
        });
        break;
      case 'ollama':
        this.provider = createOllama({
          baseURL: this.env.getOllamaApiUrl(),
        });
        break;
      default:
        throw new Error(`Unsupported AI driver: ${driver}`);
    }

    return { provider: this.provider, driver };
  }

  getChatModel(modelId?: string): LanguageModel {
    const { provider, driver } = this.getProvider();
    const model = modelId || this.env.getAiChatModel();

    if (!model) {
      throw new Error('AI_CHAT_MODEL or AI_COMPLETION_MODEL is not configured');
    }

    if (driver === 'gemini') {
      return (provider as GoogleGenerativeAIProvider)(model);
    }
    return (provider as OpenAIProvider | OpenAICompatibleProvider | OllamaProvider)(model);
  }

  getCompletionModel(modelId?: string): LanguageModel {
    const { provider, driver } = this.getProvider();
    const model = modelId || this.env.getAiCompletionModel();

    if (!model) {
      throw new Error('AI_COMPLETION_MODEL is not configured');
    }

    if (driver === 'gemini') {
      return (provider as GoogleGenerativeAIProvider)(model);
    }
    return (provider as OpenAIProvider | OpenAICompatibleProvider | OllamaProvider)(model);
  }

  getEmbeddingModel(modelId?: string, dimensions?: number): EmbeddingModel {
    const { provider, driver } = this.getProvider();
    const model = modelId || this.env.getAiEmbeddingModel();

    if (!model) {
      throw new Error('AI_EMBEDDING_MODEL is not configured');
    }

    if (driver === 'gemini') {
      const geminiProvider = provider as GoogleGenerativeAIProvider;
      return geminiProvider.textEmbeddingModel(model);
    }

    const openaiLikeProvider = provider as any;
    if (dimensions) {
      return openaiLikeProvider.embedding(model, { dimensions });
    }
    return openaiLikeProvider.embedding(model);
  }

  getEmbeddingDimensions(): number {
    return this.env.getAiEmbeddingDimension() || 1536;
  }

  getEmbeddingSupportsMrl(): boolean | undefined {
    return this.env.getAiEmbeddingSupportsMrl();
  }

  async generateText(
    messages: ModelMessage[],
    options?: {
      model?: string;
      system?: string;
      tools?: Record<string, Tool>;
      maxTokens?: number;
      temperature?: number;
    },
  ): Promise<{ text: string; finishReason?: string; usage?: any }> {
    const model = this.getChatModel(options?.model);

    const result = await generateText({
      model,
      messages,
      system: options?.system,
      tools: options?.tools,
      maxOutputTokens: options?.maxTokens,
      temperature: options?.temperature,
    });

    return {
      text: result.text,
      finishReason: result.finishReason,
      usage: result.usage,
    };
  }

  streamText(
    messages: ModelMessage[],
    options?: {
      model?: string;
      system?: string;
      tools?: Record<string, Tool>;
      maxTokens?: number;
      temperature?: number;
    },
  ): any {
    const model = this.getChatModel(options?.model);

    return streamText({
      model,
      messages,
      system: options?.system,
      tools: options?.tools,
      maxOutputTokens: options?.maxTokens,
      temperature: options?.temperature,
    });
  }

  async generateEmbedding(text: string, modelId?: string): Promise<number[]> {
    const model = this.getEmbeddingModel(modelId);
    const result = await embed({
      model,
      value: text,
    });
    return result.embedding as number[];
  }

  async generateEmbeddings(
    texts: string[],
    modelId?: string,
  ): Promise<number[][]> {
    const model = this.getEmbeddingModel(modelId);
    const result = await embedMany({
      model,
      values: texts,
    });
    return result.embeddings as number[][];
  }

  isConfigured(): boolean {
    try {
      const driver = this.env.getAiDriver();
      if (!driver) return false;

      switch (driver) {
        case 'openai':
        case 'openai-compatible':
          return !!this.env.getOpenAiApiKey();
        case 'gemini':
          return !!this.env.getGeminiApiKey();
        case 'ollama':
          return true;
        default:
          return false;
      }
    } catch {
      return false;
    }
  }
}

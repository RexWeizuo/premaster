export interface AiChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiCompletionRequest {
  messages: AiChatMessage[];
  stream?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export interface AiCompletionResponse {
  content: string;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export abstract class AiDriver {
  abstract chatCompletion(req: AiCompletionRequest): Promise<AiCompletionResponse>;
  abstract chatCompletionStream(
    req: AiCompletionRequest,
    onChunk: (text: string) => void,
    onDone: (usage?: Record<string, number>) => void,
    onError: (err: Error) => void,
  ): Promise<void>;
}

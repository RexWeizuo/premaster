import { Injectable, Logger } from "@nestjs/common";
import { AiDriver, AiCompletionRequest, AiCompletionResponse } from "./ai.provider";

export interface OpenAiConfig {
  apiKey: string;
  apiUrl: string;
  model: string;
}

@Injectable()
export class OpenAiProvider extends AiDriver {
  private readonly logger = new Logger(OpenAiProvider.name);

  constructor(private readonly config: OpenAiConfig) {
    super();
  }

  async chatCompletion(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const url = `${this.config.apiUrl}/chat/completions`;
    const body = {
      model: this.config.model,
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.maxTokens ?? 4096,
      stream: false,
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      this.logger.error(`OpenAI API error ${res.status}: ${errText}`);
      throw new Error(`AI API error: ${res.status}`);
    }

    const data: any = await res.json();
    const choice = data.choices?.[0];
    return {
      content: choice?.message?.content ?? "",
      usage: data.usage
        ? {
            promptTokens: data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
          }
        : undefined,
    };
  }

  async chatCompletionStream(
    req: AiCompletionRequest,
    onChunk: (text: string) => void,
    onDone: (usage?: Record<string, number>) => void,
    onError: (err: Error) => void,
  ): Promise<void> {
    const url = `${this.config.apiUrl}/chat/completions`;
    const body = {
      model: this.config.model,
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.maxTokens ?? 4096,
      stream: true,
    };

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        this.logger.error(`OpenAI stream error ${res.status}: ${errText}`);
        onError(new Error(`AI API error: ${res.status}`));
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) {
        onError(new Error("No response body"));
        return;
      }

      const decoder = new TextDecoder();
      let usage: Record<string, number> | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const text = decoder.decode(value, { stream: true });
        const lines = text.split("\n");

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith("data: ")) continue;
          const data = trimmed.slice(6);
          if (data === "[DONE]") continue;

          try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta;
            if (delta?.content) {
              onChunk(delta.content);
            }
            if (parsed.usage) {
              usage = {
                promptTokens: parsed.usage.prompt_tokens,
                completionTokens: parsed.usage.completion_tokens,
                totalTokens: parsed.usage.total_tokens,
              };
            }
          } catch {
            // skip malformed JSON
          }
        }
      }

      onDone(usage);
    } catch (err: any) {
      this.logger.error("Stream error", err);
      onError(err);
    }
  }
}

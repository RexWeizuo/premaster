import { Inject, Injectable } from "@nestjs/common";
import { AiDriver } from "../../../integrations/ai/ai.provider";
import { AI_DRIVER } from "../../../integrations/ai/ai.module";
import { AiAction } from "../dto/ai.dto";

const ACTION_PROMPTS: Record<AiAction, string> = {
  improve_writing: "Improve the following text while keeping its meaning. Fix grammar, clarity, and style.",
  fix_spelling_grammar: "Fix all spelling and grammar errors in the following text. Return only the corrected text.",
  make_shorter: "Make the following text more concise. Reduce length by ~30% while preserving key information.",
  make_longer: "Expand the following text with more detail and explanation. Make it about 50% longer.",
  simplify: "Simplify the following text. Use simpler words and shorter sentences.",
  change_tone: "",  // prompt parameter provides the tone
  summarize: "Summarize the following text concisely in a few sentences.",
  explain: "Explain the following text clearly and thoroughly.",
  continue_writing: "Continue writing from where the following text ends, maintaining the same style and tone.",
  translate: "",     // prompt parameter provides the language
  custom: "",         // prompt parameter provides the instruction
};

@Injectable()
export class AiService {
  constructor(@Inject(AI_DRIVER) private readonly driver: AiDriver) {}

  async generateStream(
    action: AiAction,
    content: string,
    prompt: string | undefined,
    onChunk: (text: string) => void,
    onDone: (usage?: Record<string, number>) => void,
    onError: (err: Error) => void,
  ) {
    let systemPrompt = ACTION_PROMPTS[action];
    if (action === "change_tone") {
      systemPrompt = `Rewrite the following text in a ${prompt || "professional"} tone.`;
    } else if (action === "translate") {
      systemPrompt = `Translate the following text to ${prompt || "English"}.`;
    } else if (action === "custom") {
      systemPrompt = prompt || "Process the following text as requested.";
    }

    await this.driver.chatCompletionStream(
      {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content },
        ],
        temperature: 0.7,
      },
      onChunk,
      onDone,
      onError,
    );
  }
}

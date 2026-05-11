import { IsOptional, IsString, IsArray, IsIn } from "class-validator";

export const AI_ACTIONS = [
  "improve_writing", "fix_spelling_grammar", "make_shorter", "make_longer",
  "simplify", "change_tone", "summarize", "explain", "continue_writing",
  "translate", "custom",
] as const;
export type AiAction = (typeof AI_ACTIONS)[number];

export class AiGenerateDto {
  @IsIn(AI_ACTIONS)
  action: AiAction;

  @IsString()
  content: string;

  @IsOptional()
  @IsString()
  prompt?: string;
}

export class AiChatSendDto {
  @IsOptional()
  @IsString()
  chatId?: string;

  @IsString()
  content: string;

  @IsOptional()
  @IsArray()
  mentionedPageIds?: string[];

  @IsOptional()
  @IsString()
  contextPageId?: string;

  @IsOptional()
  @IsArray()
  attachmentIds?: string[];
}

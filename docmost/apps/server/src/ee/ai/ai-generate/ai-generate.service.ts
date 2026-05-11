import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { AiProviderService } from '../ai-provider.service';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import { LicenseCheckService } from '../../../integrations/environment/license-check.service';
import { Feature } from '../../../common/features';
import { Workspace } from '@docmost/db/types/entity.types';
import { AiGenerateDto, AiAction } from './dto/ai-generate.dto';
import { ModelMessage } from 'ai';

@Injectable()
export class AiGenerateService {
  private readonly logger = new Logger(AiGenerateService.name);

  constructor(
    private readonly aiProvider: AiProviderService,
    private readonly env: EnvironmentService,
    private readonly licenseCheck: LicenseCheckService,
  ) {}

  private getActionPrompt(action: AiAction, prompt?: string): string {
    switch (action) {
      case AiAction.IMPROVE_WRITING:
        return 'Rewrite the following text to improve its clarity, flow, and overall quality while preserving the original meaning. Only output the improved text, no explanations.';

      case AiAction.FIX_SPELLING_GRAMMAR:
        return 'Fix all spelling and grammar errors in the following text. Only output the corrected text, no explanations.';

      case AiAction.MAKE_SHORTER:
        return 'Rewrite the following text to make it more concise and shorter while preserving the key message. Only output the shortened text, no explanations.';

      case AiAction.MAKE_LONGER:
        return 'Expand the following text by adding more detail, examples, and explanation while preserving the original tone and message. Only output the expanded text, no explanations.';

      case AiAction.SIMPLIFY:
        return 'Simplify the following text to make it easier to understand. Use simpler words and shorter sentences while preserving the meaning. Only output the simplified text, no explanations.';

      case AiAction.CHANGE_TONE:
        return `Rewrite the following text to have a ${(prompt || 'Professional').toLowerCase()} tone. Only output the rewritten text, no explanations.`;

      case AiAction.SUMMARIZE:
        return 'Summarize the following text concisely, capturing the key points and main ideas. Only output the summary, no explanations.';

      case AiAction.EXPLAIN:
        return 'Explain the following text in a clear, educational way. Break down complex concepts and provide context. Only output the explanation, no preamble.';

      case AiAction.CONTINUE_WRITING:
        return 'Continue writing from where the following text leaves off. Match the style, tone, and topic. Only output the continuation, no preamble.';

      case AiAction.TRANSLATE:
        return `Translate the following text to ${prompt || 'Chinese'}. Only output the translated text, no explanations.`;

      case AiAction.CUSTOM:
        return prompt || 'Process the following text as instructed. Only output the result, no explanations.';

      default:
        return 'Process the following text. Only output the result, no explanations.';
    }
  }

  async generate(
    dto: AiGenerateDto,
    workspace: Workspace,
  ): Promise<{ content: string }> {
    this.requireGenerativeAi(workspace);

    const action = dto.action || AiAction.CUSTOM;
    const systemPrompt = this.getActionPrompt(action, dto.prompt);

    const messages: ModelMessage[] = [{ role: 'user', content: dto.content }];

    try {
      const result = await this.aiProvider.generateText(messages, {
        system: systemPrompt,
        maxTokens: 4096,
        temperature: 0.7,
      });

      return { content: result.text };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`AI generate error: ${errMsg}`, error);
      throw error;
    }
  }

  async *generateStream(
    dto: AiGenerateDto,
    workspace: Workspace,
  ): AsyncGenerator<{ content: string }> {
    this.requireGenerativeAi(workspace);

    const action = dto.action || AiAction.CUSTOM;
    const systemPrompt = this.getActionPrompt(action, dto.prompt);

    const messages: ModelMessage[] = [{ role: 'user', content: dto.content }];

    try {
      const result = this.aiProvider.streamText(messages, {
        system: systemPrompt,
        maxTokens: 4096,
        temperature: 0.7,
      });

      for await (const chunk of result.fullStream) {
        if (chunk.type === 'text-delta') {
          yield { content: chunk.text };
        }
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`AI generate stream error: ${errMsg}`, error);
      throw error;
    }
  }

  private requireGenerativeAi(workspace: Workspace): void {
    if (this.env.isCloud()) return;

    const settings = (workspace.settings ?? {}) as Record<string, any>;
    const generativeAiEnabled = settings?.ai?.generative ?? false;

    if (!generativeAiEnabled) {
      const licenseKey = workspace.licenseKey;
      if (!this.licenseCheck.hasFeature(licenseKey, Feature.AI)) {
        throw new ForbiddenException('AI features require a valid enterprise license');
      }
    }
  }
}

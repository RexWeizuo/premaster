import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { AuthWorkspace } from "../../common/decorators/auth-workspace.decorator";
import { Workspace } from "@docmost/db/types/entity.types";
import { VocabService } from "./services/vocab.service";

@UseGuards(JwtAuthGuard)
@Controller("vocab")
export class VocabController {
  constructor(private readonly vocabService: VocabService) {}

  @HttpCode(HttpStatus.OK)
  @Post("stats")
  async getStats(@AuthWorkspace() workspace: Workspace, @Body() _body?: any) {
    return this.vocabService.getStats(workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post("daily-tasks")
  async getDailyTasks(@AuthWorkspace() workspace: Workspace, @Body() _body?: any) {
    return this.vocabService.getDailyTasks(workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post("save-session")
  async saveSession(
    @Body() body: {
      currentRound: number;
      currentIndex: number;
      round1Results: Record<string, string>;
      round2WordIds: string[];
      stats: { known: number; unknown: number; mastered: number };
    },
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.vocabService.saveSession(workspace.id, body);
  }

  @HttpCode(HttpStatus.OK)
  @Post(":pageId/review")
  async reviewWord(
    @Param("pageId") pageId: string,
    @Body() body: { known: boolean; mastered: boolean; userNotes?: string; userMeaning?: string },
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.vocabService.reviewWord(pageId, body, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post("settings")
  async updateSettings(
    @Body() body: { dailyNewWords: number },
    @AuthWorkspace() workspace: Workspace,
  ) {
    return this.vocabService.updateSettings(body.dailyNewWords, workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post("reset")
  async resetSession(@AuthWorkspace() workspace: Workspace, @Body() _body?: any) {
    return this.vocabService.resetSession(workspace.id);
  }
}

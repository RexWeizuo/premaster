import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { Workspace } from '@docmost/db/types/entity.types';
import { LicenseService } from './license.service';
import { IsNotEmpty, IsString } from 'class-validator';

class ActivateLicenseDto {
  @IsNotEmpty()
  @IsString()
  licenseKey: string;
}

@UseGuards(JwtAuthGuard)
@Controller('license')
export class LicenseController {
  constructor(private readonly licenseService: LicenseService) {}

  @HttpCode(HttpStatus.OK)
  @Post('info')
  async getLicenseInfo(@AuthWorkspace() workspace: Workspace) {
    return this.licenseService.getLicenseInfo(workspace.id);
  }

  @HttpCode(HttpStatus.OK)
  @Post('activate')
  async activateLicense(
    @AuthWorkspace() workspace: Workspace,
    @Body() dto: ActivateLicenseDto,
  ) {
    try {
      return await this.licenseService.activateLicense(workspace.id, dto.licenseKey);
    } catch (error: any) {
      throw new BadRequestException(error?.message || 'Invalid license key');
    }
  }

  @HttpCode(HttpStatus.OK)
  @Post('remove')
  async removeLicense(@AuthWorkspace() workspace: Workspace) {
    await this.licenseService.removeLicense(workspace.id);
    return { success: true };
  }
}

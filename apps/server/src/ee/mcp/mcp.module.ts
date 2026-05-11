import { Module } from '@nestjs/common';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';
import { EnvironmentModule } from '../../integrations/environment/environment.module';

@Module({
  imports: [EnvironmentModule],
  controllers: [McpController],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}

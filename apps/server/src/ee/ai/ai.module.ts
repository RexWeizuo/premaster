import { Global, Module } from '@nestjs/common';
import { AiProviderService } from './ai-provider.service';
import { EnvironmentModule } from '../../integrations/environment/environment.module';

@Global()
@Module({
  imports: [EnvironmentModule],
  providers: [AiProviderService],
  exports: [AiProviderService],
})
export class AiModule {}

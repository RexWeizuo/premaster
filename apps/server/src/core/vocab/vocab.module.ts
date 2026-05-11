import { Module } from "@nestjs/common";
import { VocabController } from "./vocab.controller";
import { VocabService } from "./services/vocab.service";

@Module({
  controllers: [VocabController],
  providers: [VocabService],
  exports: [VocabService],
})
export class VocabModule {}

import { Module } from '@nestjs/common';
import { AnalysisController } from './analysis.controller';
import { AnalysisService } from './analysis.service';
import { AnalysisStore } from './analysis.store';

@Module({
  controllers: [AnalysisController],
  providers: [AnalysisStore, AnalysisService],
})
export class AnalysisModule {}

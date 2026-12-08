import { Module } from '@nestjs/common';
import { AgentRunner, ElpisAgentRunner } from './agent-runner';
import { AnalysisController } from './analysis.controller';
import { AnalysisService } from './analysis.service';
import { AnalysisStore } from './analysis.store';
import { ProgressHub } from './progress';

@Module({
  controllers: [AnalysisController],
  providers: [AnalysisStore, ProgressHub, AnalysisService, { provide: AgentRunner, useClass: ElpisAgentRunner }],
})
export class AnalysisModule {}

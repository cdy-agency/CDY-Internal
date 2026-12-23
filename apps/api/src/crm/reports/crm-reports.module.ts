import { Module } from '@nestjs/common';
import { CrmReportsService } from './crm-reports.service';
import { CrmReportsController } from './crm-reports.controller';
import { PipelineMonthlyService } from './pipeline-monthly.service';

@Module({
  controllers: [CrmReportsController],
  providers: [CrmReportsService, PipelineMonthlyService],
  exports: [CrmReportsService, PipelineMonthlyService],
})
export class CrmReportsModule {}

import { Module } from '@nestjs/common';
import { CeoDashboardController } from './ceo-dashboard.controller';
import { CeoDashboardService } from './ceo-dashboard.service';
import { CeoOverviewService } from './ceo-overview.service';
import { CrmReportsModule } from '../crm/reports/crm-reports.module';

@Module({
  imports: [CrmReportsModule],
  controllers: [CeoDashboardController],
  providers: [CeoDashboardService, CeoOverviewService],
})
export class CeoDashboardModule {}

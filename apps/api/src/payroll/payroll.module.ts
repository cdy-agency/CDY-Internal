import { Module } from '@nestjs/common';
import { PayrollController } from './payroll.controller';
import { PayrollService } from './payroll.service';
import { PayslipPdfService } from './payslip-pdf.service';
import { PayslipEmailService } from './payslip-email.service';
import { AuditModule } from '../audit/audit.module';
import { SalaryAdvancesService } from './salary-advances.service';
import { SalaryAdvancesController } from './salary-advances.controller';

@Module({
  imports: [AuditModule],
  controllers: [SalaryAdvancesController, PayrollController],
  providers: [PayrollService, PayslipPdfService, PayslipEmailService, SalaryAdvancesService],
  exports: [PayrollService, SalaryAdvancesService],
})
export class PayrollModule {}

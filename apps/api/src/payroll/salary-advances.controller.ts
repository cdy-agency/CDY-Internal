import { Body, Controller, Get, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { CurrentUser, JwtPayload } from '../auth/decorators/current-user.decorator';
import { SalaryAdvancesService } from './salary-advances.service';
import {
  CreateSalaryAdvanceDto,
  PaySalaryAdvanceDto,
  RecordAdvanceRepaymentDto,
  RejectSalaryAdvanceDto,
  SalaryAdvanceFiltersDto,
  UpdateSalaryAdvanceDto,
} from './dto/salary-advance.dto';

@ApiTags('payroll')
@ApiBearerAuth()
@Controller('payroll')
export class SalaryAdvancesController {
  constructor(private readonly advances: SalaryAdvancesService) {}

  @Get('dashboard')
  @RequirePermission('finance.payroll', 'read')
  @ApiOperation({ summary: 'Payroll dashboard: payroll, advances, deductions, net payable, payment status' })
  async dashboard(@Query('month') month?: string) {
    const data = await this.advances.payrollDashboard(month ?? new Date().toISOString().slice(0, 7));
    return { data, statusCode: HttpStatus.OK };
  }

  @Get('advances')
  @RequirePermission('finance.payroll', 'read')
  @ApiOperation({ summary: 'List salary advances' })
  async list(@Query() filters: SalaryAdvanceFiltersDto) {
    const data = await this.advances.list(filters);
    return { data, statusCode: HttpStatus.OK };
  }

  @Get('advances/by-employee')
  @RequirePermission('finance.payroll', 'read')
  @ApiOperation({ summary: 'Advances taken, recovered and outstanding per employee' })
  async byEmployee() {
    const data = await this.advances.summaryByEmployee();
    return { data, statusCode: HttpStatus.OK };
  }

  @Get('advances/:id')
  @RequirePermission('finance.payroll', 'read')
  async get(@Param('id') id: string) {
    const data = await this.advances.get(id);
    return { data, statusCode: HttpStatus.OK };
  }

  @Post('advances')
  @RequirePermission('finance.payroll', 'write')
  @ApiOperation({ summary: 'Record a salary advance request' })
  async create(@Body() dto: CreateSalaryAdvanceDto, @CurrentUser() user: JwtPayload) {
    const data = await this.advances.create(dto, user.sub, user.email);
    return { data, message: 'Salary advance recorded', statusCode: HttpStatus.CREATED };
  }

  @Patch('advances/:id')
  @RequirePermission('finance.payroll', 'write')
  async update(@Param('id') id: string, @Body() dto: UpdateSalaryAdvanceDto, @CurrentUser() user: JwtPayload) {
    const data = await this.advances.update(id, dto, user.sub, user.email);
    return { data, message: 'Salary advance updated', statusCode: HttpStatus.OK };
  }

  @Post('advances/:id/approve')
  @RequirePermission('finance.payroll', 'write')
  async approve(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    const data = await this.advances.approve(id, user.sub, user.email);
    return { data, message: 'Salary advance approved', statusCode: HttpStatus.OK };
  }

  @Post('advances/:id/reject')
  @RequirePermission('finance.payroll', 'write')
  async reject(@Param('id') id: string, @Body() dto: RejectSalaryAdvanceDto, @CurrentUser() user: JwtPayload) {
    const data = await this.advances.reject(id, dto.reason, user.sub, user.email);
    return { data, message: 'Salary advance rejected', statusCode: HttpStatus.OK };
  }

  @Post('advances/:id/cancel')
  @RequirePermission('finance.payroll', 'write')
  async cancel(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    const data = await this.advances.cancel(id, user.sub, user.email);
    return { data, message: 'Salary advance cancelled', statusCode: HttpStatus.OK };
  }

  @Post('advances/:id/pay')
  @RequirePermission('finance.payroll', 'write')
  @ApiOperation({ summary: 'Mark an approved advance as paid to the employee' })
  async pay(@Param('id') id: string, @Body() dto: PaySalaryAdvanceDto, @CurrentUser() user: JwtPayload) {
    const data = await this.advances.markPaid(id, dto, user.sub, user.email);
    return { data, message: 'Salary advance paid', statusCode: HttpStatus.OK };
  }

  @Post('advances/:id/repayments')
  @RequirePermission('finance.payroll', 'write')
  @ApiOperation({ summary: 'Record a direct (cash) repayment of an advance' })
  async repay(@Param('id') id: string, @Body() dto: RecordAdvanceRepaymentDto, @CurrentUser() user: JwtPayload) {
    const data = await this.advances.recordRepayment(id, dto, user.sub, user.email);
    return { data, message: 'Repayment recorded', statusCode: HttpStatus.CREATED };
  }
}

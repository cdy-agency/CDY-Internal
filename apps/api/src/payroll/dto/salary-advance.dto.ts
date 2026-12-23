import { Type } from 'class-transformer';
import { AdvanceRecoveryMethod, SalaryAdvanceStatus } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateSalaryAdvanceDto {
  /** User id of the employee (same id payroll line items use). */
  @IsString()
  @IsNotEmpty()
  employeeId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsDateString()
  requestDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason!: string;

  @IsEnum(AdvanceRecoveryMethod)
  recoveryMethod!: AdvanceRecoveryMethod;

  /** Required for INSTALMENTS: amount deducted from each payroll. */
  @ValidateIf((o) => o.recoveryMethod === AdvanceRecoveryMethod.INSTALMENTS)
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  instalmentAmount?: number;

  @IsOptional()
  @IsDateString()
  expectedRecoveryDate?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateSalaryAdvanceDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount?: number;

  @IsOptional()
  @IsDateString()
  requestDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @IsOptional()
  @IsEnum(AdvanceRecoveryMethod)
  recoveryMethod?: AdvanceRecoveryMethod;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  instalmentAmount?: number;

  @IsOptional()
  @IsDateString()
  expectedRecoveryDate?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class RejectSalaryAdvanceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class PaySalaryAdvanceDto {
  @IsOptional()
  @IsDateString()
  paymentDate?: string;

  /** Company account the advance was paid from. */
  @IsOptional()
  @IsString()
  paidFromAccountId?: string;
}

export class RecordAdvanceRepaymentDto {
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsDateString()
  recoveredAt?: string;

  /** Company account the cash was paid back into. */
  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class SalaryAdvanceFiltersDto {
  @IsOptional()
  @IsString()
  employeeId?: string;

  @IsOptional()
  @IsEnum(SalaryAdvanceStatus)
  status?: SalaryAdvanceStatus;

  /** true = only advances with an outstanding balance. */
  @IsOptional()
  @IsString()
  outstanding?: string;
}

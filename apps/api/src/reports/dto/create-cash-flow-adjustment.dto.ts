import { Type } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  IsNumber,
  Min,
  IsIn,
  IsDateString,
  IsOptional,
} from 'class-validator';

export class CreateCashFlowAdjustmentDto {
  @IsString()
  @IsNotEmpty()
  label!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsIn(['IN', 'OUT'])
  direction!: 'IN' | 'OUT';

  @IsDateString()
  date!: string;

  /** Forecast category (see FORECAST_CATEGORY_LABELS in cash-flow-forecast.service). */
  @IsOptional()
  @IsIn(['CLIENT_INVOICES', 'RETAINERS', 'PROJECT', 'CONFIRMED_INCOME', 'OTHER_IN', 'SALARIES', 'RENT', 'UTILITIES', 'SUPPLIER', 'LOAN_REPAYMENT', 'VAT', 'OTHER'])
  category?: string;

  @IsOptional()
  @IsIn(['NONE', 'MONTHLY'])
  recurrence?: 'NONE' | 'MONTHLY';

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

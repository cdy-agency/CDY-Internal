import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { DASHBOARD_VIEWS, DashboardView } from '../dashboard.service';
import { IncomeCategory } from '@prisma/client';

const toArray = ({ value }: { value: unknown }) =>
  value === undefined || value === ''
    ? undefined
    : Array.isArray(value)
      ? value
      : String(value)
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean);

export class DashboardQueryDto {
  @IsOptional()
  @IsIn(DASHBOARD_VIEWS)
  view?: DashboardView;
}

export class DateRangeDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

export class AsOfDto {
  @IsOptional()
  @IsDateString()
  asOf?: string;
}

export class PerformanceQueryDto extends DateRangeDto {
  @IsOptional()
  @IsIn(['month', 'quarter', 'year'])
  granularity?: 'month' | 'quarter' | 'year';

  /** Comma-separated income categories to filter revenue & income by source. */
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @IsEnum(IncomeCategory, { each: true })
  incomeCategories?: IncomeCategory[];
}

export class ForecastQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(365)
  days?: number;
}

export class JournalQueryDto extends DateRangeDto {
  @IsOptional()
  @IsString()
  sourceType?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number = 50;
}

export class VatQueryDto extends DateRangeDto {
  @IsOptional()
  @IsIn(['month', 'quarter'])
  granularity?: 'month' | 'quarter';
}

export class VatExportQueryDto extends VatQueryDto {
  @IsIn(['transactions', 'output', 'input', 'payments', 'summary'])
  kind!: 'transactions' | 'output' | 'input' | 'payments' | 'summary';
}

export class ManualJournalLineDto {
  @IsString()
  @IsNotEmpty()
  accountCode!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  debit!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  credit!: number;

  @IsOptional()
  @IsString()
  memo?: string;
}

export class CreateManualJournalDto {
  @IsDateString()
  date!: string;

  @IsString()
  @IsNotEmpty()
  description!: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => ManualJournalLineDto)
  lines!: ManualJournalLineDto[];
}

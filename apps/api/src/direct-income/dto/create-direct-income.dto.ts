import {
  IsString,
  IsNotEmpty,
  IsNumber,
  Min,
  IsDateString,
  IsOptional,
  IsEnum,
} from 'class-validator';
import { IncomeCategory, PaymentMethod } from '@prisma/client';

export class CreateDirectIncomeDto {
  @IsString()
  @IsOptional()
  clientId?: string;

  @IsString()
  @IsOptional()
  ventureId?: string;

  @IsString()
  @IsNotEmpty()
  description!: string;

  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsString()
  @IsOptional()
  currency?: string;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsString()
  @IsOptional()
  reference?: string;

  @IsString()
  @IsOptional()
  category?: string;

  @IsDateString()
  @IsOptional()
  date?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  /** Income classification. LOAN → liability, CAPITAL → equity; neither is revenue. */
  @IsEnum(IncomeCategory)
  @IsOptional()
  incomeCategory?: IncomeCategory;

  /** Company bank / momo / cash account the money landed in. */
  @IsString()
  @IsOptional()
  accountId?: string;

  @IsString()
  @IsOptional()
  projectId?: string;

  /** Output VAT contained in `amount` (amount is gross). */
  @IsNumber()
  @Min(0)
  @IsOptional()
  vatAmount?: number;
}

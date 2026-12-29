import {
  IsString,
  IsNotEmpty,
  IsNumber,
  Min,
  IsDateString,
  IsOptional,
  IsEnum,
  IsBoolean,
} from 'class-validator';
import { PaymentMethod } from '@prisma/client';

export class CreateBillDto {
  @IsString()
  @IsNotEmpty()
  vendorName!: string;

  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsString()
  @IsOptional()
  currency?: string;

  @IsDateString()
  dueDate!: string;

  @IsString()
  @IsOptional()
  notes?: string;

  /** Input VAT included in `amount` (from the supplier's VAT invoice). */
  @IsNumber()
  @Min(0)
  @IsOptional()
  vatAmount?: number;

  /** True only with a valid VAT (EBM) invoice on file — makes the VAT recoverable. */
  @IsBoolean()
  @IsOptional()
  vatEligible?: boolean;

  @IsString()
  @IsOptional()
  supplierInvoiceNumber?: string;
}

export class PayBillDto {
  @IsDateString()
  paidAt!: string;

  /** Amount paid now. Leave out to pay the whole balance. */
  @IsNumber()
  @Min(0.01)
  @IsOptional()
  amount?: number;

  /** Company account the bill was paid from. */
  @IsString()
  @IsOptional()
  accountId?: string;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsString()
  @IsOptional()
  reference?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

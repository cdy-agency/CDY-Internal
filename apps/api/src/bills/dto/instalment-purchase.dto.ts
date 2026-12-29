import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AssetCategory, DepreciationMethod, PaymentMethod } from '@prisma/client';

export class InstalmentLineDto {
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsDateString()
  dueDate!: string;
}

/** Equipment bought on credit goes to the asset register at its full price. */
export class InstalmentAssetDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(AssetCategory)
  category!: AssetCategory;

  @IsInt()
  @Min(1)
  @Max(600)
  usefulLifeMonths!: number;

  @IsEnum(DepreciationMethod)
  @IsOptional()
  depreciationMethod?: DepreciationMethod;

  @IsNumber()
  @Min(0)
  @IsOptional()
  salvageValue?: number;

  @IsString()
  @IsOptional()
  description?: string;
}

/** A payment made on the day of purchase (deposit / first instalment). */
export class FirstPaymentDto {
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsDateString()
  paidAt!: string;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsString()
  @IsOptional()
  accountId?: string;

  @IsString()
  @IsOptional()
  reference?: string;
}

export class InstalmentPurchaseDto {
  @IsString()
  @IsNotEmpty()
  vendorName!: string;

  /** Bill category (what was bought); ignored for the P&L when `asset` is set. */
  @IsString()
  @IsNotEmpty()
  category!: string;

  /** Full price, VAT included. */
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsString()
  @IsOptional()
  currency?: string;

  /** Day the goods or service were received: the cost and the debt start here. */
  @IsDateString()
  purchaseDate!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(120)
  @ValidateNested({ each: true })
  @Type(() => InstalmentLineDto)
  instalments!: InstalmentLineDto[];

  @ValidateNested()
  @Type(() => InstalmentAssetDto)
  @IsOptional()
  asset?: InstalmentAssetDto;

  @ValidateNested()
  @Type(() => FirstPaymentDto)
  @IsOptional()
  paidNow?: FirstPaymentDto;

  @IsNumber()
  @Min(0)
  @IsOptional()
  vatAmount?: number;

  @IsBoolean()
  @IsOptional()
  vatEligible?: boolean;

  @IsString()
  @IsOptional()
  supplierInvoiceNumber?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

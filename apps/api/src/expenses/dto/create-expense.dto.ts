import { Transform, Type } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsNumber,
  IsInt,
  Min,
  Max,
  IsDateString,
  IsOptional,
  IsBoolean,
  ValidateIf,
} from 'class-validator';
import {
  AssetCategory,
  DepreciationMethod,
  ExpenseCategory,
  ExpenseClassification,
  PaymentMethod,
} from '@prisma/client';

/** Multipart form fields arrive as strings — normalise "true"/"false". */
const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true' || value === '1' || value === 1;

export class CreateExpenseDto {
  @IsString()
  @IsNotEmpty()
  vendorName!: string;

  @IsEnum(ExpenseCategory)
  category!: ExpenseCategory;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsString()
  @IsOptional()
  currency?: string;

  @IsDateString()
  date!: string;

  @IsString()
  @IsOptional()
  projectId?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  ventureId?: string;

  @IsEnum(PaymentMethod)
  @IsOptional()
  paymentMethod?: PaymentMethod;

  @IsString()
  @IsOptional()
  paymentReference?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  ventureSharePercent?: number;

  // ── Accounting classification ───────────────────────────────

  /** OPERATING_EXPENSE (default) or ASSET_PURCHASE (capitalised + depreciated). */
  @IsEnum(ExpenseClassification)
  @IsOptional()
  classification?: ExpenseClassification;

  /** Company account the money was paid from. */
  @IsString()
  @IsOptional()
  accountId?: string;

  /** Input VAT included in `amount`. */
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @IsOptional()
  inputVatAmount?: number;

  /** True only with a valid VAT (EBM) invoice from the supplier on file. */
  @Transform(toBool)
  @IsBoolean()
  @IsOptional()
  inputVatEligible?: boolean;

  @IsString()
  @IsOptional()
  supplierInvoiceNumber?: string;

  @IsString()
  @IsOptional()
  supplierTin?: string;

  // ── Asset details (required when classification = ASSET_PURCHASE) ──

  @ValidateIf((o: CreateExpenseDto) => o.classification === ExpenseClassification.ASSET_PURCHASE)
  @IsString()
  @IsNotEmpty()
  assetName?: string;

  @ValidateIf((o: CreateExpenseDto) => o.classification === ExpenseClassification.ASSET_PURCHASE)
  @IsEnum(AssetCategory)
  assetCategory?: AssetCategory;

  @ValidateIf((o: CreateExpenseDto) => o.classification === ExpenseClassification.ASSET_PURCHASE)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  usefulLifeMonths?: number;

  @IsEnum(DepreciationMethod)
  @IsOptional()
  depreciationMethod?: DepreciationMethod;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @IsOptional()
  salvageValue?: number;

  @IsString()
  @IsOptional()
  assetDescription?: string;
}

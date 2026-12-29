import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, Min, ValidateIf } from 'class-validator';
import { AssetCategory, DepreciationMethod, ExpenseClassification } from '@prisma/client';

/**
 * Moves an expense between running costs and the asset register. Allowed at
 * any time (the 24-hour edit window does not apply) because it changes only
 * how the expense is classified, never its amount, date or supplier.
 */
export class ReclassifyExpenseDto {
  @IsEnum(ExpenseClassification)
  classification!: ExpenseClassification;

  @ValidateIf((o: ReclassifyExpenseDto) => o.classification === ExpenseClassification.ASSET_PURCHASE)
  @IsString()
  @IsNotEmpty()
  assetName?: string;

  @ValidateIf((o: ReclassifyExpenseDto) => o.classification === ExpenseClassification.ASSET_PURCHASE)
  @IsEnum(AssetCategory)
  assetCategory?: AssetCategory;

  @ValidateIf((o: ReclassifyExpenseDto) => o.classification === ExpenseClassification.ASSET_PURCHASE)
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

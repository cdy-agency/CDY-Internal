import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { AssetCategory, DepreciationMethod } from '@prisma/client';

export class CreateFixedAssetDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(AssetCategory)
  category!: AssetCategory;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  purchaseValue!: number;

  @IsDateString()
  purchaseDate!: string;

  /** Useful life in months (e.g. 36 for a laptop). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  usefulLifeMonths!: number;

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
  description?: string;

  /** Company account that paid (direct registration). Omit for assets owned before the system. */
  @IsString()
  @IsOptional()
  fundingAccountId?: string;
}

export class UpdateFixedAssetDto extends PartialType(CreateFixedAssetDto) {}

export class DisposeFixedAssetDto {
  @IsDateString()
  disposedAt!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @IsOptional()
  disposalValue?: number;

  @IsString()
  @IsOptional()
  disposalAccountId?: string;
}

/** Asset fields captured on an expense classified as ASSET_PURCHASE. */
export class ExpenseAssetDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(AssetCategory)
  category!: AssetCategory;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  usefulLifeMonths!: number;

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
  description?: string;

  /** Defaults to the expense date. */
  @IsDateString()
  @IsOptional()
  purchaseDate?: string;
}

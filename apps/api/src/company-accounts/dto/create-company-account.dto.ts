import { Type } from 'class-transformer';
import { IsString, IsNotEmpty, IsOptional, IsEnum, IsNumber, IsDateString } from 'class-validator';
import { CompanyAccountType } from '@prisma/client';

export class CreateCompanyAccountDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(CompanyAccountType)
  type!: CompanyAccountType;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsString()
  accountNumber?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  /** Balance on openingBalanceDate, before any transaction recorded in the system. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  openingBalance?: number;

  @IsOptional()
  @IsDateString()
  openingBalanceDate?: string;
}

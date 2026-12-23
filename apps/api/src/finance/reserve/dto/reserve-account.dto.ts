import { PartialType } from '@nestjs/mapped-types';
import { ReserveCategory } from '@prisma/client';
import { IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateReserveAccountDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsEnum(ReserveCategory)
  category!: ReserveCategory;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateReserveAccountDto extends PartialType(CreateReserveAccountDto) {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

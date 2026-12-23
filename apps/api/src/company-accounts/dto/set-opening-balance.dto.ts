import { Type } from 'class-transformer';
import { IsDateString, IsNumber, IsOptional } from 'class-validator';

export class SetOpeningBalanceDto {
  @Type(() => Number)
  @IsNumber()
  openingBalance!: number;

  @IsOptional()
  @IsDateString()
  openingBalanceDate?: string;
}

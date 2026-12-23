import { IsDateString, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class DepositDto {
  /** Target reserve account. Optional for backwards compatibility: the
   *  oldest active reserve account is used when omitted. */
  @IsOptional()
  @IsString()
  reserveAccountId?: string;

  @IsNumber()
  @Min(1)
  amount!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description!: string;

  @IsOptional()
  @IsString()
  reference?: string;

  /** Operating company account (bank / momo / cash) the money leaves. */
  @IsOptional()
  @IsString()
  companyAccountId?: string;

  @IsOptional()
  @IsDateString()
  transactionDate?: string;
}

import { PipelineStage } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsString, Matches } from 'class-validator';

export class PipelineMonthlyQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  to?: string;

  @IsOptional()
  @IsIn(['month', 'quarter', 'year'])
  granularity?: 'month' | 'quarter' | 'year';

  @IsOptional()
  @IsString()
  salespersonId?: string;

  @IsOptional()
  @IsEnum(PipelineStage)
  stage?: PipelineStage;
}

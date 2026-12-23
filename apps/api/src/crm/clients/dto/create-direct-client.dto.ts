import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  IsBoolean,
  Max,
} from 'class-validator';
import { ClientService, ClientSource, ClientType, VatPricingMode } from '@prisma/client';

export class CreateDirectClientDto {
  @IsEnum(ClientType)
  clientType!: ClientType;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  companyName?: string;

  @IsString()
  @IsNotEmpty()
  contactName!: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsString()
  industry?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  assignedTo?: string;

  @IsOptional()
  @IsEnum(ClientSource)
  source?: ClientSource;

  @IsEnum(ClientService)
  primaryService!: ClientService;

  @IsOptional()
  @IsNumber()
  @Min(0)
  serviceValue?: number;

  @IsOptional()
  @IsString()
  serviceCurrency?: string;

  @IsOptional()
  @IsString()
  ventureId?: string;

  // ── VAT configuration (Rwanda standard rate 18%) ──
  /** Does this client pay VAT? */
  @IsOptional()
  @IsBoolean()
  vatApplicable?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  vatRate?: number;

  /** EXCLUSIVE: VAT added on top of prices. INCLUSIVE: prices include VAT. */
  @IsOptional()
  @IsEnum(VatPricingMode)
  vatPricing?: VatPricingMode;

  /** Client TIN, shown on VAT records. */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  taxId?: string;
}

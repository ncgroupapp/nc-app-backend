import { IsString, IsNotEmpty, IsOptional, IsNumber, IsDateString, IsEnum, IsArray, MaxLength, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export class CreateImportDto {
  @ApiPropertyOptional({ description: 'Al crear se ignora: el número es correlativo' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  folder?: string;

  @ApiPropertyOptional({ description: 'Número de carpeta del despachante' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  brokerFolder?: string;

  @ApiProperty()
  @IsNumber()
  @IsNotEmpty()
  providerId!: number;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  transport!: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  arbitrage?: string;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  exchangeRate!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  packageCount!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  totalWeight!: number;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  originCurrency!: string;

  @Type(() => Date)
  @ApiProperty()
  @IsNotEmpty()
  importDate!: Date;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  status?: string;

  @ApiPropertyOptional()
  @IsArray()
  @IsOptional()
  productIds?: number[];

  @ApiPropertyOptional()
  @IsArray()
  @IsOptional()
  licitationIds?: number[];

  // Cost Structure A: Base Costs
  @ApiProperty()
  @IsNumber()
  @Min(0)
  fobOrigin!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  fobUsd!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  freightOrigin!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  freightUsd!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  insuranceOrigin!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  insuranceUsd!: number;

  // Cost Structure B: Tributos Oficiales Exentos de IVA (Rates)
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  advanceVat?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  advanceVatRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  transitGuide?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  transitGuideRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  imaduni?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  imaduniRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  vat?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  vatRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  surcharge?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  surchargeRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  consularFees?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  consularFeesRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  tcu?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  tcuRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  auriStamps?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  auriStampsRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  tsa?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  tsaRate?: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  bankCharges!: number;

  // Cost Structure C: Otros Pagos Exentos de IVA
  @ApiPropertyOptional()
  @IsOptional()
  otherExemptPayments?: Record<string, number>;

  // Cost Structure D: Pagos Gravados de IVA (Rates)
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  dispatchExpenses?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  dispatchExpensesRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  customsSurcharge?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  customsSurchargeRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  fees?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  feesRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  externalFreight?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  externalFreightRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  insuranceTax?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  insuranceTaxRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  internalFreight?: number;

  @ApiPropertyOptional({ description: 'Porcentaje del CIF; se usa solo si no viene el importe' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  internalFreightRate?: number;
}

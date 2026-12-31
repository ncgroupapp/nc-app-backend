import { PartialType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, MaxLength, Min } from "class-validator";

export class SavePurchaseOrderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  number!: string;

  @IsOptional()
  @IsDateString()
  issueDate?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  clientId?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  licitationId?: number | null;

  @IsOptional()
  @IsIn(["UYU", "USD"])
  currency?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  total?: number | null;

  @IsOptional()
  @IsString()
  notes?: string | null;

  /** Invoices (billing documents) this order was billed with */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  invoiceIds?: number[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  remitoIds?: number[];
}

export class UpdatePurchaseOrderDto extends PartialType(SavePurchaseOrderDto) {}

export class FilterControlDto {
  /** Leaves out what is older than this date (YYYY-MM-DD) */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;
}

export class ReviewFindingDto {
  @IsString()
  @Matches(/^[a-z_]+:[\d.:-]+$/)
  @MaxLength(200)
  key!: string;

  @IsBoolean()
  reviewed!: boolean;
}

export class FilterInboxDto {
  @IsOptional()
  @IsIn(["pendiente", "confirmada", "descartada"])
  status?: "pendiente" | "confirmada" | "descartada";
}

export class DiscardInboxOrderDto {
  @IsBoolean()
  discarded!: boolean;
}

export class FilterPurchaseOrdersDto {
  @IsOptional()
  @IsString()
  search?: string;

  /** Only the orders linked to this licitation */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  licitationId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

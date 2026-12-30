import { PartialType } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from "class-validator";

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

/** The same payment or collection, shown in a personal account too */
export class BankShareDto {
  @Type(() => Number)
  @IsInt()
  accountId!: number;

  @IsIn(["salida", "entrada"])
  direction!: "salida" | "entrada";

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;
}

export class SaveBankMovementDto {
  @Type(() => Number)
  @IsInt()
  accountId!: number;

  @Type(() => Number)
  @IsInt()
  conceptId!: number;

  /** "pendiente" has not moved the balance yet */
  @IsIn(["realizado", "pendiente"])
  status!: "realizado" | "pendiente";

  /** "salida" is Debe, "entrada" is Haber */
  @IsIn(["salida", "entrada"])
  direction!: "salida" | "entrada";

  @IsOptional()
  @IsDateString()
  date?: string | null;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  operation?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  detail?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  voucher?: string | null;

  /** In the account currency; worked out from pesos and exchange rate when both are given */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amountUyu?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @IsPositive()
  exchangeRate?: number | null;

  /** Personal accounts where it also appears; only for the company accounts */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => BankShareDto)
  shares?: BankShareDto[];
}

export class UpdateBankMovementDto extends PartialType(SaveBankMovementDto) {}

export class SettleBankMovementDto {
  @IsDateString()
  date!: string;
}

export class UpdateBankAccountDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  openingBalance!: number;

  @IsDateString()
  openingDate!: string;
}

export class SaveBankCategoryDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  concepts!: string[];
}

export class BankStatementPdfDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: "La fecha tiene que ser AAAA-MM-DD",
  })
  @IsDateString()
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: "La fecha tiene que ser AAAA-MM-DD",
  })
  @IsDateString()
  to?: string;
}

export class BankSummaryDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: "El mes tiene que ser AAAA-MM",
  })
  month!: string;
}

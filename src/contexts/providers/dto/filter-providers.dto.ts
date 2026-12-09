import { IsIn, IsOptional, IsString } from "class-validator";
import { PaginationDto } from "../../shared/dto/pagination.dto";

export class FilterProvidersDto extends PaginationDto {
  @IsOptional()
  @IsString()
  rut?: string;

  @IsOptional()
  @IsString()
  brand?: string;

  /** uy: Uruguayan providers, ext: foreign ones, incomplete: Uruguayan without RUT or no email/phone */
  @IsOptional()
  @IsIn(["uy", "ext", "incomplete"])
  scope?: "uy" | "ext" | "incomplete";
}

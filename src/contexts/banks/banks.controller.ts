import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UseInterceptors,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import { TransformInterceptor } from "../shared/interceptors/transform.interceptor";
import { BanksService } from "./banks.service";
import {
  BankStatementPdfDto,
  BankSummaryDto,
  SaveBankCategoryDto,
  SaveBankMovementDto,
  SettleBankMovementDto,
  UpdateBankAccountDto,
  UpdateBankMovementDto,
} from "./dto/bank.dto";

@ApiTags("banks")
@Controller("banks")
@UseInterceptors(TransformInterceptor)
export class BanksController {
  constructor(private readonly banksService: BanksService) {}

  @Get()
  @ApiOperation({
    summary:
      "Cuentas (sin saldo), rubros y pendientes de las cuentas de la empresa",
  })
  overview() {
    return this.banksService.overview();
  }

  @Get("summary")
  @ApiOperation({ summary: "Gastos del mes por rubro, concepto y cuenta" })
  summary(@Query() query: BankSummaryDto) {
    return this.banksService.summary(query.month);
  }

  @Get("accounts/:id")
  @ApiOperation({ summary: "Estado de cuenta con saldo y previsiones" })
  statement(@Param("id", ParseIntPipe) id: number) {
    return this.banksService.statement(id);
  }

  @Get("accounts/:id/pdf")
  @ApiOperation({
    summary: "Resumen de cuenta en PDF, entero o entre dos fechas",
  })
  async statementPdf(
    @Param("id", ParseIntPipe) id: number,
    @Query() query: BankStatementPdfDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const file = await this.banksService.statementPdf(id, query);
    reply.header("Content-Type", "application/pdf");
    reply.header(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(file.fileName)}"`,
    );
    reply.send(file.data);
  }

  @Patch("accounts/:id")
  @ApiOperation({ summary: "Cambiar el saldo inicial y su fecha" })
  updateAccount(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateBankAccountDto,
  ) {
    return this.banksService.updateAccount(id, dto);
  }

  @Post("categories")
  @ApiOperation({
    summary:
      "Crear un rubro con sus conceptos, o sumarle conceptos a uno que ya existe",
  })
  saveCategory(@Body() dto: SaveBankCategoryDto) {
    return this.banksService.saveCategory(dto);
  }

  @Post("movements")
  create(@Body() dto: SaveBankMovementDto) {
    return this.banksService.create(dto);
  }

  @Post("movements/:id/settle")
  @ApiOperation({ summary: "Marcar un pendiente como pagado o cobrado" })
  settle(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: SettleBankMovementDto,
  ) {
    return this.banksService.settle(id, dto.date);
  }

  @Patch("movements/:id")
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateBankMovementDto,
  ) {
    return this.banksService.update(id, dto);
  }

  @Delete("movements/:id")
  remove(@Param("id", ParseIntPipe) id: number) {
    return this.banksService.remove(id);
  }
}

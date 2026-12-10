import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  ParseIntPipe,
  Logger,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import { HttpException } from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
} from "@nestjs/swagger";
import { CostComparisonProduct, LicitationDeleteImpact, LicitationMonthlyAmount, LicitationsService } from "./licitations.service";
import { CreateLicitationDto } from "./dto/create-licitation.dto";
import { UpdateLicitationDto } from "./dto/update-licitation.dto";
import { Licitation, LicitationStatus } from "./entities/licitation.entity";
import { PaginationDto } from "../shared/dto/pagination.dto";
import { PaginatedResult } from "../shared/interfaces/paginated-result.interface";
import { TransformInterceptor } from "../shared/interceptors/transform.interceptor";

@ApiTags("licitations")
@Controller("licitations")
@UseInterceptors(TransformInterceptor)
export class LicitationsController {
  private readonly logger = new Logger(LicitationsController.name);

  constructor(private readonly licitationsService: LicitationsService) {}

  @Post()
  @ApiOperation({ summary: "Create a new licitation" })
  @ApiResponse({
    status: 201,
    description: "Licitation created successfully",
    type: Licitation,
  })
  @ApiResponse({ status: 400, description: "Bad request" })
  @ApiResponse({ status: 404, description: "Client or products not found" })
  async create(
    @Body() createLicitationDto: CreateLicitationDto,
  ): Promise<Licitation> {
    this.logger.log(`POST /licitations - Creating licitation with call number: ${createLicitationDto.callNumber}`);
    return this.licitationsService.create(createLicitationDto);
  }

  @Get("status-counts")
  @ApiOperation({ summary: "Number of licitations in each status, over all licitations" })
  async countByStatus(): Promise<Record<LicitationStatus, number>> {
    return this.licitationsService.countByStatus();
  }

  @Get("monthly-amounts")
  @ApiOperation({ summary: "Quoted amount per month, status and currency of one year" })
  async monthlyAmounts(
    @Query("year", new ParseIntPipe({ optional: true })) year?: number,
  ): Promise<{ firstYear: number; months: LicitationMonthlyAmount[] }> {
    return this.licitationsService.monthlyAmounts(year ?? new Date().getFullYear());
  }

  @Get("next-internal-number")
  @ApiOperation({ summary: "Next correlative internal number (NC-<year>-<nnn>)" })
  async getNextInternalNumber(): Promise<{ internalNumber: string }> {
    return { internalNumber: await this.licitationsService.nextInternalNumber() };
  }

  @Get()
  @ApiOperation({ summary: "Get all licitations" })
  @ApiResponse({
    status: 200,
    description: "List of licitations",
    type: [Licitation],
  })
  async findAll(@Query() paginationDto: PaginationDto): Promise<PaginatedResult<Licitation>> {
    this.logger.debug("GET /licitations");
    return this.licitationsService.findAll(paginationDto);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get a licitation by ID" })
  @ApiResponse({
    status: 200,
    description: "Licitation found",
    type: Licitation,
  })
  @ApiResponse({ status: 404, description: "Licitation not found" })
  async findOne(@Param("id", ParseIntPipe) id: number): Promise<Licitation> {
    this.logger.debug(`GET /licitations/${id}`);
    return this.licitationsService.findOne(id);
  }

  @Patch(":id")
  @ApiOperation({ summary: "Update a licitation" })
  @ApiResponse({
    status: 200,
    description: "Licitation updated successfully",
    type: Licitation,
  })
  @ApiResponse({ status: 404, description: "Licitation not found" })
  @ApiResponse({ status: 400, description: "Bad request" })
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Body() updateLicitationDto: UpdateLicitationDto,
  ): Promise<Licitation> {
    this.logger.log(`PATCH /licitations/${id} - Updating licitation`);
    return this.licitationsService.update(id, updateLicitationDto);
  }

  @Get(":id/cost-comparison")
  @ApiOperation({ summary: "Supplier offers (price, VAT, brand, delivery, origin) for each requested product" })
  async getCostComparison(@Param("id", ParseIntPipe) id: number): Promise<CostComparisonProduct[]> {
    return this.licitationsService.getCostComparison(id);
  }

  @Get(":id/delete-impact")
  @ApiOperation({ summary: "What deleting a licitation would remove (quotations) and whether it is allowed" })
  async getDeleteImpact(@Param("id", ParseIntPipe) id: number): Promise<LicitationDeleteImpact> {
    return this.licitationsService.getDeleteImpact(id);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Delete a licitation" })
  @ApiResponse({
    status: 200,
    description: "Licitation deleted successfully",
  })
  @ApiResponse({ status: 404, description: "Licitation not found" })
  async remove(@Param("id", ParseIntPipe) id: number): Promise<void> {
    this.logger.log(`DELETE /licitations/${id} - Deleting licitation`);
    await this.licitationsService.remove(id);
  }

  @Patch(":id/close")
  @ApiOperation({ summary: "Close a licitation" })
  @ApiResponse({
    status: 200,
    description: "Licitation closed successfully",
    type: Licitation,
  })
  @ApiResponse({ status: 404, description: "Licitation not found" })
  @ApiResponse({ status: 400, description: "Licitation already closed" })
  async close(@Param("id", ParseIntPipe) id: number): Promise<Licitation> {
    this.logger.log(`PATCH /licitations/${id}/close - Closing licitation`);
    return this.licitationsService.closeLicitation(id);
  }
}


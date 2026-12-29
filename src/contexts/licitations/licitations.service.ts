import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, In } from "typeorm";
import { CreateLicitationDto, ProductWithQuantityDto } from "./dto/create-licitation.dto";
import { UpdateLicitationDto } from "./dto/update-licitation.dto";
import { Licitation, LicitationStatus } from "./entities/licitation.entity";
import { LicitationProduct } from "./entities/licitation-product.entity";
import { Client } from "@/contexts/clients/entities/client.entity";
import { Product } from "@/contexts/products/entities/product.entity";
import { Quotation, QuotationStatus } from "@/contexts/quotation/entities/quotation.entity";
import { PaginationDto } from "../shared/dto/pagination.dto";
import { PaginatedResult } from "../shared/interfaces/paginated-result.interface";
import { ERROR_MESSAGES } from "../shared/constants/error-messages.constants";

/** Quoted amount (with IVA) of the licitations of one month, status and currency */
export interface LicitationMonthlyAmount {
  month: number;
  status: LicitationStatus;
  currency: string;
  total: number;
  count: number;
}

export interface LicitationDeleteImpact {
  quotations: Array<{ id: number; identifier: string; status: string }>;
  adjudications: number;
  deliveries: number;
  canDelete: boolean;
}

export interface CostComparisonOffer {
  offerId: number;
  providerId: number;
  providerName: string;
  /** Brand the provider offers (null when it was not loaded). */
  brand: string | null;
  currency: string;
  /** Unit price without VAT. */
  price: number;
  /** VAT percentage (e.g. 22). */
  iva: number;
  /** Delivery time in days. */
  delivery: number;
  origin: string | null;
  /** Person who loaded the offer (null in older offers). */
  loadedBy: string | null;
}

export interface CostComparisonProduct {
  productId: number;
  name: string;
  code: string | null;
  productBrand: string | null;
  quantity: number;
  offers: CostComparisonOffer[];
}

@Injectable()
export class LicitationsService {
  private readonly logger = new Logger(LicitationsService.name);

  constructor(
    @InjectRepository(Licitation)
    private readonly licitationRepository: Repository<Licitation>,
    @InjectRepository(LicitationProduct)
    private readonly licitationProductRepository: Repository<LicitationProduct>,
    @InjectRepository(Client)
    private readonly clientRepository: Repository<Client>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(Quotation)
    private readonly quotationRepository: Repository<Quotation>,
  ) {}

  /**
   * Next correlative internal number for the current year (Uruguay time): NC-2026-001,
   * NC-2026-002… restarting at 001 every January. Numbers in other formats are ignored.
   */
  async nextInternalNumber(): Promise<string> {
    const year = new Date(Date.now() - 3 * 60 * 60 * 1000).getUTCFullYear();
    const prefix = `NC-${year}-`;
    const rows: Array<{ max: number | null }> = await this.licitationRepository.query(
      `SELECT MAX(CAST(substring(trim("internalNumber") FROM '^NC-[0-9]{4}-([0-9]+)$') AS integer)) AS max
         FROM licitations WHERE trim("internalNumber") LIKE $1`,
      [`${prefix}%`],
    );
    const next = (rows[0]?.max ?? 0) + 1;
    return `${prefix}${String(next).padStart(3, "0")}`;
  }

  async create(
    createLicitationDto: CreateLicitationDto,
  ): Promise<Licitation> {
    this.logger.log(
      `Creating licitation with call number: ${createLicitationDto.callNumber}, internal number: ${createLicitationDto.internalNumber}`,
    );
    const { clientId, products, productIds, startDate, deadlineDate, internalNumber, ...licitationData } =
      createLicitationDto;

    const start = new Date(startDate);
    const deadline = new Date(deadlineDate);
    this.validateDateRange(start, deadline, startDate, deadlineDate);

    const client = await this.validateClientExists(clientId);
    
    // Determine products to add - support both new format (products) and legacy (productIds)
    const productsWithQuantity = this.normalizeProductsInput(products, productIds);
    await this.validateProductsExist(productsWithQuantity.map(p => p.productId));

    try {
      // Create and save licitation first
      const licitation = this.licitationRepository.create({
        ...licitationData,
        internalNumber: internalNumber?.trim() || (await this.nextInternalNumber()),
        startDate: start,
        deadlineDate: deadline,
        client,
        clientId,
        status: createLicitationDto.status || LicitationStatus.PENDING,
      });

      const savedLicitation = await this.licitationRepository.save(licitation);

      // Create licitation products with quantities
      const licitationProducts = productsWithQuantity.map(({ productId, quantity }) =>
        this.licitationProductRepository.create({
          licitationId: savedLicitation.id,
          productId,
          quantity: quantity || 1,
        })
      );

      await this.licitationProductRepository.save(licitationProducts);

      this.logger.log(
        `Licitation created successfully with ID: ${savedLicitation.id}, call number: ${savedLicitation.callNumber}`,
      );
      
      // Return with loaded relations
      return this.findOne(savedLicitation.id);
    } catch (error) {
      this.logger.error(
        `Failed to create licitation with call number: ${createLicitationDto.callNumber}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  private normalizeProductsInput(
    products?: ProductWithQuantityDto[],
    productIds?: number[],
  ): ProductWithQuantityDto[] {
    // If products array is provided, use it
    if (products && products.length > 0) {
      return products;
    }
    
    // Otherwise, convert legacy productIds to products with quantity 1
    if (productIds && productIds.length > 0) {
      return productIds.map(productId => ({ productId, quantity: 1 }));
    }

    return [];
  }

  /** How many licitations there are in each status, over all of them (not just one page). */
  async countByStatus(): Promise<Record<LicitationStatus, number>> {
    const rows: Array<{ status: LicitationStatus; count: number }> = await this.licitationRepository.query(
      `SELECT status, count(*)::int AS count FROM licitations GROUP BY status`,
    );
    const counts = Object.fromEntries(Object.values(LicitationStatus).map((s) => [s, 0])) as Record<LicitationStatus, number>;
    for (const { status, count } of rows) counts[status] = count;
    return counts;
  }

  /** Per month of the year (by start date), status and currency: the quotation total with IVA and how many licitations */
  async monthlyAmounts(year: number): Promise<{ firstYear: number; months: LicitationMonthlyAmount[] }> {
    const rows: Array<{ month: number; status: LicitationStatus; currency: string; total: string; count: number }> =
      await this.licitationRepository.query(
        `SELECT extract(month FROM l."startDate")::int AS month, l.status, qi.currency::text AS currency,
                sum(qi."priceWithIVA" * qi.quantity) AS total, count(DISTINCT l.id)::int AS count
           FROM licitations l
           JOIN quotations q ON q."licitationId" = l.id
           JOIN quotation_items qi ON qi."quotationId" = q.id
          WHERE extract(year FROM l."startDate") = $1 AND qi.currency IS NOT NULL
          GROUP BY 1, 2, 3
          ORDER BY 1`,
        [year],
      );
    const [{ first }] = await this.licitationRepository.query(
      `SELECT min(extract(year FROM "startDate"))::int AS first FROM licitations`,
    );
    return {
      firstYear: first ?? year,
      months: rows.map((r) => ({ ...r, total: Math.round(Number(r.total) * 100) / 100 })),
    };
  }

  async findAll(paginationDto: PaginationDto): Promise<PaginatedResult<Licitation>> {
    const { page = 1, limit = 10, search, status, clientId, clientIds, dateFrom, dateTo } = paginationDto;
    this.logger.debug(`Finding all licitations with filters: search=${search}, status=${status}, clientId=${clientId}, clientIds=${clientIds}, dateFrom=${dateFrom}, dateTo=${dateTo}`);

    const queryBuilder = this.licitationRepository
      .createQueryBuilder("licitation")
      .leftJoinAndSelect("licitation.client", "client")
      .leftJoinAndSelect("licitation.licitationProducts", "licitationProducts")
      .leftJoinAndSelect("licitationProducts.product", "product")
      .orderBy("licitation.createdAt", "DESC");

    if (search) {
      queryBuilder.andWhere(
        "(licitation.callNumber ILIKE :search OR licitation.internalNumber ILIKE :search OR client.name ILIKE :search OR product.code ILIKE :search OR array_to_string(product.equivalentCodes, ',') ILIKE :search)",
        { search: `%${search}%` }
      );
    }

    if (status) {
      queryBuilder.andWhere("licitation.status = :status", { status });
    }

    if (clientId) {
      queryBuilder.andWhere("licitation.clientId = :clientId", { clientId });
    }

    if (clientIds) {
      const ids = clientIds.split(',').map(Number).filter(n => !isNaN(n));
      if (ids.length > 0) {
        queryBuilder.andWhere("licitation.clientId IN (:...clientIds)", { clientIds: ids });
      }
    }

    if (dateFrom) {
      const fromDate = new Date(dateFrom);
      queryBuilder.andWhere("licitation.startDate >= :fromDate", { fromDate });
    }

    if (dateTo) {
      const toDate = new Date(dateTo);
      toDate.setHours(23, 59, 59, 999); // Include entire day
      queryBuilder.andWhere("licitation.startDate <= :toDate", { toDate });
    }

    const [data, total] = await queryBuilder
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    this.logger.log(`Found ${data.length} licitations (total: ${total})`);
    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
        limit,
      },
    };
  }

  async findOne(id: number): Promise<Licitation> {
    this.logger.debug(`Finding licitation with ID: ${id}`);
    const licitation = await this.licitationRepository.findOne({
      where: { id },
      relations: ["client", "licitationProducts", "licitationProducts.product"],
    });
    if (!licitation) {
      this.logger.warn(`Licitation with ID ${id} not found`);
      throw new NotFoundException(ERROR_MESSAGES.LICITATIONS.NOT_FOUND(id));
    }
    this.logger.debug(`Licitation found: ${licitation.callNumber}`);
    return licitation;
  }

  async update(
    id: number,
    updateLicitationDto: UpdateLicitationDto,
  ): Promise<Licitation> {
    this.logger.log(`Updating licitation with ID: ${id}`);
    const licitation = await this.findOne(id);

    const { clientId, products, productIds, startDate, deadlineDate, ...fieldsToUpdate } =
      updateLicitationDto;

    if (startDate || deadlineDate) {
      const start = startDate ? new Date(startDate) : licitation.startDate;
      const deadline = deadlineDate
        ? new Date(deadlineDate)
        : licitation.deadlineDate;
      this.validateDateRange(
        start,
        deadline,
        startDate || licitation.startDate.toISOString(),
        deadlineDate || licitation.deadlineDate.toISOString(),
      );
      if (startDate) licitation.startDate = start;
      if (deadlineDate) licitation.deadlineDate = deadline;
    }

    if (clientId !== undefined) {
      const client = await this.validateClientExists(clientId);
      licitation.client = client;
      licitation.clientId = clientId;
    }

    // Handle products update
    const productsWithQuantity = this.normalizeProductsInput(products, productIds);
    if (productsWithQuantity.length > 0) {
      await this.validateProductsExist(productsWithQuantity.map(p => p.productId));
      
      // Identify products being removed to check for conflicts
      const currentProductIds = licitation.licitationProducts?.map(lp => lp.productId) || [];
      const newProductIds = productsWithQuantity.map(p => p.productId);
      const removedProductIds = currentProductIds.filter(pid => !newProductIds.includes(pid));

      for (const productId of removedProductIds) {
        const hasConflict = await this.checkQuotationConflict(id, productId);
        if (hasConflict) {
          const product = licitation.licitationProducts?.find(lp => lp.productId === productId)?.product;
          throw new BadRequestException(
            `No se puede eliminar el producto "${product?.name || productId}" porque ya tiene cotizaciones asociadas en esta licitación.`
          );
        }
      }
    }

    this.updateLicitationFields(licitation, fieldsToUpdate);
    // The product rows are written directly below; leaving the loaded list on the entity would make
    // the cascading save() detach the new rows (licitationId = null) and fail.
    licitation.licitationProducts = undefined;

    try {
      // Products and fields in one transaction, so a failure leaves the licitation as it was
      await this.licitationRepository.manager.transaction(async (manager) => {
        if (productsWithQuantity.length > 0) {
          await manager.delete(LicitationProduct, { licitationId: id });
          await manager.save(
            LicitationProduct,
            productsWithQuantity.map(({ productId, quantity }) =>
              manager.create(LicitationProduct, { licitationId: id, productId, quantity: quantity || 1 }),
            ),
          );
        }
        await manager.save(Licitation, licitation);
      });
      this.logger.log(
        `Licitation updated successfully: ID ${id}, call number: ${licitation.callNumber}`,
      );
      return this.findOne(id);
    } catch (error) {
      this.logger.error(
        `Failed to update licitation with ID: ${id}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  private async checkQuotationConflict(licitationId: number, productId: number): Promise<boolean> {
    const quotations = await this.quotationRepository.find({
      where: { licitationId },
      relations: ["items"],
    });

    // Check if any quotation item references this product
    return quotations.some(q => 
      q.items.some(item => item.productId === productId)
    );
  }

  /**
   * What deleting a licitation would remove. Licitations with adjudications or deliveries
   * cannot be deleted (they are real business records); their quotations are deleted with it.
   */
  /** Every supplier offer for each requested product of the licitation, cheapest (with VAT) first. */
  async getCostComparison(id: number): Promise<CostComparisonProduct[]> {
    const licitation = await this.licitationRepository.findOne({ where: { id } });
    if (!licitation) throw new NotFoundException(`Licitación ${id} no encontrada`);

    const rows: Array<Omit<CostComparisonProduct, "offers"> & Partial<CostComparisonOffer>> =
      await this.licitationRepository.query(
        `SELECT p.id AS "productId", p.name, p.code, p.brand AS "productBrand", lp.quantity,
                o.id AS "offerId", o."providerId", pr.name AS "providerName", o.brand,
                o.currency, o.price::float AS price, o.iva::float AS iva, o.delivery, o.origin,
                o."loadedBy"
           FROM licitation_products lp
           JOIN products p ON p.id = lp."productId"
           LEFT JOIN offers o ON o."productId" = p.id
           LEFT JOIN providers pr ON pr.id = o."providerId"
          WHERE lp."licitationId" = $1
          ORDER BY lp.id, o.price * (1 + o.iva / 100) ASC NULLS LAST`,
        [id],
      );

    const products = new Map<number, CostComparisonProduct>();
    for (const { productId, name, code, productBrand, quantity, offerId, ...offer } of rows) {
      if (!products.has(productId)) {
        products.set(productId, { productId, name, code, productBrand, quantity, offers: [] });
      }
      if (offerId) {
        products.get(productId)!.offers.push({ ...(offer as Omit<CostComparisonOffer, "offerId">), offerId });
      }
    }
    return [...products.values()];
  }

  async getDeleteImpact(id: number): Promise<LicitationDeleteImpact> {
    const licitation = await this.licitationRepository.findOne({ where: { id } });
    if (!licitation) throw new NotFoundException(`Licitación ${id} no encontrada`);

    const quotations = await this.quotationRepository.find({
      where: { licitationId: id },
      select: ["id", "quotationIdentifier", "status"],
    });
    const quotationIds = quotations.map((q) => q.id);
    const [{ adjudications }] = await this.licitationRepository.query(
      `SELECT count(*)::int AS adjudications FROM adjudications
        WHERE "licitationId" = $1 OR ("quotationId" = ANY($2::int[]))`,
      [id, quotationIds],
    );
    const [{ deliveries }] = await this.licitationRepository.query(
      `SELECT count(*)::int AS deliveries FROM deliveries WHERE "licitationId" = $1`,
      [id],
    );
    return {
      quotations: quotations.map((q) => ({ id: q.id, identifier: q.quotationIdentifier, status: q.status })),
      adjudications,
      deliveries,
      canDelete: adjudications === 0 && deliveries === 0,
    };
  }

  async remove(id: number): Promise<void> {
    this.logger.log(`Deleting licitation with ID: ${id}`);
    const licitation = await this.findOne(id);
    const impact = await this.getDeleteImpact(id);
    if (!impact.canDelete) {
      throw new ConflictException(
        `No se puede eliminar la licitación ${licitation.callNumber}: tiene ${impact.adjudications} adjudicación(es) y ${impact.deliveries} entrega(s)`,
      );
    }

    try {
      await this.licitationRepository.manager.transaction(async (manager) => {
        // Quotations reference the licitation without cascade: delete them first (their items cascade)
        if (impact.quotations.length > 0) {
          await manager.delete(Quotation, { id: In(impact.quotations.map((q) => q.id)) });
        }
        await manager.remove(licitation);
      });
      this.logger.log(
        `Licitation deleted successfully: ID ${id}, call number: ${licitation.callNumber}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to delete licitation with ID: ${id}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  async closeLicitation(id: number): Promise<Licitation> {
    this.logger.log(`Closing licitation with ID: ${id}`);
    const licitation = await this.findOne(id);

    if (licitation.status === LicitationStatus.CLOSED) {
      this.logger.warn(`Licitation with ID ${id} is already closed`);
      throw new BadRequestException(ERROR_MESSAGES.LICITATIONS.ALREADY_CLOSED);
    }

    try {
      // Update licitation status to CLOSED
      licitation.status = LicitationStatus.CLOSED;
      licitation.closedAt = new Date();
      await this.licitationRepository.save(licitation);

      // Update related quotations: set status to FINALIZED if they are in CREATED
      const quotations = await this.quotationRepository.find({
        where: { licitationId: id },
      });

      for (const quotation of quotations) {
        if (quotation.status === QuotationStatus.CREATED) {
          quotation.status = QuotationStatus.FINALIZED;
          await this.quotationRepository.save(quotation);
          this.logger.debug(
            `Quotation ${quotation.id} marked as FINALIZED due to licitation closure`,
          );
        }
      }

      this.logger.log(
        `Licitation closed successfully: ID ${id}, call number: ${licitation.callNumber}`,
      );
      return this.findOne(id);
    } catch (error) {
      this.logger.error(
        `Failed to close licitation with ID: ${id}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  private validateDateRange(
    startDate: Date,
    deadlineDate: Date,
    startDateString: string,
    deadlineDateString: string,
  ): void {
    if (deadlineDate <= startDate) {
      this.logger.warn(
        `Invalid date range: deadline ${deadlineDateString} must be after start ${startDateString}`,
      );
      throw new BadRequestException(ERROR_MESSAGES.LICITATIONS.INVALID_DATE_RANGE);
    }
  }

  private async validateClientExists(clientId: number): Promise<Client> {
    const client = await this.clientRepository.findOne({
      where: { id: clientId },
    });
    if (!client) {
      this.logger.warn(`Client with ID ${clientId} not found`);
      throw new NotFoundException(ERROR_MESSAGES.CLIENTS.NOT_FOUND(clientId));
    }
    return client;
  }

  private async validateProductsExist(
    productIds: number[],
  ): Promise<Product[]> {
    if (productIds.length === 0) {
      this.logger.warn("No products provided for licitation");
      throw new BadRequestException(ERROR_MESSAGES.LICITATIONS.PRODUCT_REQUIRED);
    }

    const products = await this.productRepository.findBy({
      id: In(productIds),
    });

    if (products.length !== productIds.length) {
      const foundIds = products.map((p) => p.id);
      const missingIds = productIds.filter((id) => !foundIds.includes(id));
      this.logger.warn(
        `Products with IDs [${missingIds.join(", ")}] not found. Found products: [${foundIds.join(", ")}]`,
      );
      throw new NotFoundException(ERROR_MESSAGES.PRODUCTS.NOT_FOUND_MANY(missingIds.join(", ")));
    }

    return products;
  }

  private updateLicitationFields(
    licitation: Licitation,
    fieldsToUpdate: Partial<UpdateLicitationDto>,
  ): void {
    Object.assign(licitation, fieldsToUpdate);
  }
}

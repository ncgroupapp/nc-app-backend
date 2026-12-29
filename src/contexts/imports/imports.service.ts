import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, In } from 'typeorm';
import { CreateImportDto } from './dto/create-import.dto';
import { UpdateImportDto } from './dto/update-import.dto';
import { Import } from './entities/import.entity';
import { Product } from '../products/entities/product.entity';
import { Licitation } from '../licitations/entities/licitation.entity';
import { Provider } from '../providers/entities/provider.entity';
import { PaginatedResult } from "../shared/interfaces/paginated-result.interface";
import { ERROR_MESSAGES } from "../shared/constants/error-messages.constants";
import { todayInUruguay } from '../certificates/certificate-status';
import { FilterImportsDto } from './dto/filter-imports.dto';

const EXEMPT_KEYS = [
  'advanceVat',
  'transitGuide',
  'imaduni',
  'vat',
  'surcharge',
  'consularFees',
  'tcu',
  'auriStamps',
  'tsa',
] as const;
const TAXED_KEYS = [
  'dispatchExpenses',
  'customsSurcharge',
  'fees',
  'externalFreight',
  'insuranceTax',
  'internalFreight',
] as const;
const COST_KEYS = [...EXEMPT_KEYS, ...TAXED_KEYS] as const;
type CostKey = (typeof COST_KEYS)[number];

/** Serializes the numbering so two folders opened at once do not get the same number */
const FOLDER_LOCK = 'imports.folder';

/** The correlative numbering starts with folder 001/2027 */
const FIRST_FOLDER_YEAR = 2027;
const FOLDER_COMPANY = 'NC GROUP SAS';

const round2 = (value: number) => Math.round(value * 100) / 100;

@Injectable()
export class ImportsService {
  constructor(
    @InjectRepository(Import)
    private readonly importRepository: Repository<Import>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(Licitation)
    private readonly licitationRepository: Repository<Licitation>,
    @InjectRepository(Provider)
    private readonly providerRepository: Repository<Provider>,
  ) {}

  async create(createImportDto: CreateImportDto): Promise<Import> {
    const { productIds, licitationIds, providerId, ...importData } = createImportDto;

    const provider = await this.providerRepository.findOneBy({ id: providerId });
    if (!provider) {
      throw new NotFoundException(ERROR_MESSAGES.PROVIDERS.NOT_FOUND(providerId));
    }

    const newImport = this.importRepository.create({
      ...importData,
      provider,
      status: importData.status || 'En Tránsito',
    });

    if (productIds && productIds.length > 0) {
      const products = await this.productRepository.findBy({ id: In(productIds) });
      newImport.products = products;
    }

    if (licitationIds && licitationIds.length > 0) {
      const licitations = await this.licitationRepository.findBy({ id: In(licitationIds) });
      newImport.licitations = licitations;
    }

    this.calculateCosts(newImport, importData);

    return this.importRepository.manager.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [FOLDER_LOCK]);
      newImport.folder = await this.nextFolder(manager);
      return manager.save(Import, newImport);
    });
  }

  /**
   * "N° 001/2027 NC GROUP SAS": the highest number of the year + 1, starting again every year.
   * Folders with other formats are ignored.
   */
  async nextFolder(manager: EntityManager = this.importRepository.manager): Promise<string> {
    const year = Math.max(FIRST_FOLDER_YEAR, Number(todayInUruguay().slice(0, 4)));
    const [row] = await manager.query(
      'SELECT COALESCE(MAX(CAST(substring(folder FROM $1::text) AS integer)), 0) AS last FROM imports',
      [`^N° (\\d{1,8})/${year} `],
    );
    return `N° ${String(Number(row.last) + 1).padStart(3, '0')}/${year} ${FOLDER_COMPANY}`;
  }

  async findAll(filters?: FilterImportsDto): Promise<PaginatedResult<Import>> {
    const { page = 1, limit = 10 } = filters || {};

    const queryBuilder = this.importRepository
      .createQueryBuilder('import')
      .leftJoinAndSelect('import.provider', 'provider')
      .leftJoinAndSelect('import.products', 'products')
      .leftJoinAndSelect('import.licitations', 'licitations')
      .orderBy('import.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (filters) {
      if (filters.status) {
        queryBuilder.andWhere('import.status ILIKE :status', { status: `%${filters.status}%` });
      }

      if (filters.providerIds && filters.providerIds.length > 0) {
        queryBuilder.andWhere('provider.id IN (:...providerIds)', { providerIds: filters.providerIds });
      } else if (filters.providerId) {
        queryBuilder.andWhere('provider.id = :providerId', { providerId: filters.providerId });
      }

      if (filters.importDate) {
        queryBuilder.andWhere('DATE(import.importDate) = :importDate', { importDate: filters.importDate });
      } else {
        if (filters.fromDate) {
          queryBuilder.andWhere('DATE(import.importDate) >= :fromDate', { fromDate: filters.fromDate });
        }

        if (filters.toDate) {
          queryBuilder.andWhere('DATE(import.importDate) <= :toDate', { toDate: filters.toDate });
        }

        if (filters.search) {
          queryBuilder.andWhere(
            '(import.folder ILIKE :search OR import.brokerFolder ILIKE :search OR import.transport ILIKE :search OR provider.name ILIKE :search)',
            { search: `%${filters.search}%` },
          );
        }
      }
    }

    const [data, total] = await queryBuilder.getManyAndCount();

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

  async findOne(id: number): Promise<Import> {
    const importEntity = await this.importRepository.findOne({
      where: { id },
      relations: ['provider', 'products', 'licitations'],
    });

    if (!importEntity) {
      throw new NotFoundException(ERROR_MESSAGES.IMPORTS.NOT_FOUND(id));
    }

    return importEntity;
  }

  async update(id: number, updateImportDto: UpdateImportDto): Promise<Import> {
    const importEntity = await this.findOne(id);
    const { productIds, licitationIds, providerId, ...updateData } = updateImportDto;

    if (providerId) {
      const provider = await this.providerRepository.findOneBy({ id: providerId });
      if (!provider) {
        throw new NotFoundException(ERROR_MESSAGES.PROVIDERS.NOT_FOUND(providerId));
      }
      importEntity.provider = provider;
    }

    if (productIds) {
      const products = await this.productRepository.findBy({ id: In(productIds) });
      importEntity.products = products;
    }

    if (licitationIds) {
      const licitations = await this.licitationRepository.findBy({ id: In(licitationIds) });
      importEntity.licitations = licitations;
    }

    Object.assign(importEntity, updateData);
    this.calculateCosts(importEntity, updateData);

    return this.importRepository.save(importEntity);
  }

  async remove(id: number): Promise<void> {
    await this.findOne(id);
    await this.importRepository.manager.transaction(async (manager) => {
      // Only the links are deleted; the products and licitations stay
      await manager.query('DELETE FROM import_products WHERE "importId" = $1', [id]);
      await manager.query('DELETE FROM import_licitations WHERE "importId" = $1', [id]);
      // Its PDFs go with it (ON DELETE CASCADE)
      await manager.delete(Import, id);
    });
  }

  async setClosed(id: number, closed: boolean): Promise<Import> {
    const importEntity = await this.findOne(id);
    const closedAt = closed ? (importEntity.closedAt ?? new Date()) : null;
    await this.importRepository.update(id, { closedAt });
    return this.findOne(id);
  }

  /**
   * Costs are loaded as amounts. A percentage of the CIF is used only when the request brings
   * the rate without its amount; costs the request does not mention keep their stored amount.
   */
  private calculateCosts(importEntity: Import, input: Partial<CreateImportDto>) {
    const cif = Number(importEntity.fobUsd) + Number(importEntity.freightUsd) + Number(importEntity.insuranceUsd);
    importEntity.cif = cif;

    for (const key of COST_KEYS) {
      const rateKey = `${key}Rate` as const;
      const amount = input[key];
      const rate = input[rateKey];
      if (amount !== undefined) {
        importEntity[key] = amount;
        // Informative only; the column holds up to 999.99
        importEntity[rateKey] = cif > 0 ? Math.min(999.99, round2((amount / cif) * 100)) : 0;
      } else if (rate !== undefined) {
        importEntity[key] = round2(cif * (rate / 100));
      }
    }

    const sum = (keys: readonly CostKey[]) => keys.reduce((total, key) => total + Number(importEntity[key] ?? 0), 0);

    // B. Tributos Oficiales Exentos de IVA
    importEntity.subtotalA = round2(sum(EXEMPT_KEYS) + Number(importEntity.bankCharges ?? 0));

    // C. Otros Pagos Exentos de IVA
    importEntity.subtotalB = round2(
      Object.values(importEntity.otherExemptPayments ?? {}).reduce((total, value) => total + Number(value), 0),
    );

    // D. Pagos Gravados de IVA (22%)
    const taxed = sum(TAXED_KEYS);
    importEntity.vatSubject = round2(taxed * 0.22);
    importEntity.subtotalC = round2(taxed + importEntity.vatSubject);
  }
}

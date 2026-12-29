import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { IMPORT_DOCUMENT_TYPES, ImportDocument, ImportDocumentType } from './entities/import-document.entity';
import { Import } from './entities/import.entity';

export const MAX_IMPORT_DOCUMENT_SIZE = 15 * 1024 * 1024;

/** Migrations are not run on deploy, so the schema is ensured on startup. */
const ENSURE_SCHEMA_SQL = `
  ALTER TABLE "imports" ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMPTZ;
  ALTER TABLE "imports" ADD COLUMN IF NOT EXISTS "brokerFolder" character varying(50);
  CREATE TABLE IF NOT EXISTS "import_documents" (
    "id" SERIAL PRIMARY KEY,
    "importId" integer NOT NULL REFERENCES "imports"("id") ON DELETE CASCADE,
    "type" character varying(30) NOT NULL,
    "fileName" character varying(255) NOT NULL,
    "fileSize" integer NOT NULL,
    "fileData" bytea NOT NULL,
    "createdAt" TIMESTAMP NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS "IDX_import_documents_importId" ON "import_documents" ("importId");
`;

@Injectable()
export class ImportDocumentsService implements OnModuleInit {
  private readonly logger = new Logger(ImportDocumentsService.name);

  constructor(
    @InjectRepository(ImportDocument)
    private readonly repository: Repository<ImportDocument>,
    @InjectRepository(Import)
    private readonly importRepository: Repository<Import>,
    private readonly dataSource: DataSource,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.dataSource.query(ENSURE_SCHEMA_SQL);
    } catch (error) {
      this.logger.error('Could not ensure import documents schema', error instanceof Error ? error.stack : String(error));
    }
  }

  async findAll(importId: number): Promise<ImportDocument[]> {
    await this.assertImport(importId);
    return this.repository.find({ where: { importId }, order: { createdAt: 'ASC', id: 'ASC' } });
  }

  async add(importId: number, type: string, file: { fileName: string; data: Buffer }): Promise<ImportDocument> {
    await this.assertImport(importId);
    if (!IMPORT_DOCUMENT_TYPES.includes(type as ImportDocumentType)) {
      throw new BadRequestException('Elegí qué tipo de documento es');
    }
    // The header must be near the start; some generators put a few bytes before it
    if (!file.data.subarray(0, 1024).includes('%PDF-')) {
      throw new BadRequestException('El archivo tiene que ser un PDF');
    }
    const saved = await this.repository.save(
      this.repository.create({
        importId,
        type: type as ImportDocumentType,
        fileName: file.fileName.slice(0, 255),
        fileSize: file.data.length,
        fileData: file.data,
      }),
    );
    return this.repository.findOneByOrFail({ id: saved.id });
  }

  async getFile(importId: number, id: number): Promise<ImportDocument> {
    const document = await this.repository
      .createQueryBuilder('document')
      .addSelect('document.fileData')
      .where('document.id = :id AND document.importId = :importId', { id, importId })
      .getOne();
    if (!document) throw new NotFoundException('Documento no encontrado');
    return document;
  }

  async remove(importId: number, id: number): Promise<void> {
    const result = await this.repository.delete({ id, importId });
    if (!result.affected) throw new NotFoundException('Documento no encontrado');
  }

  private async assertImport(importId: number): Promise<void> {
    if (!(await this.importRepository.existsBy({ id: importId }))) {
      throw new NotFoundException(`Importación ${importId} no encontrada`);
    }
  }
}

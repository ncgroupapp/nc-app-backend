import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { MultipartFile } from '@fastify/multipart';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { readPdfText } from '../billing/pdf-reader';
import { parseBrokerInvoice } from './broker-invoice-parser';
import { ImportsService } from './imports.service';
import { ImportDocumentsService, MAX_IMPORT_DOCUMENT_SIZE } from './import-documents.service';
import { CreateImportDto } from './dto/create-import.dto';
import { UpdateImportDto } from './dto/update-import.dto';
import { FilterImportsDto } from './dto/filter-imports.dto';
import { Import } from './entities/import.entity';
import { PaginatedResult } from '../shared/interfaces/paginated-result.interface';
import { TransformInterceptor } from "../shared/interceptors/transform.interceptor";

type MultipartRequest = FastifyRequest & {
  isMultipart: () => boolean;
  file: (options?: { limits?: { fileSize?: number } }) => Promise<MultipartFile | undefined>;
};

async function readUpload(req: FastifyRequest): Promise<{ fileName: string; data: Buffer }> {
  const request = req as MultipartRequest;
  if (typeof request.isMultipart !== 'function' || !request.isMultipart()) {
    throw new BadRequestException('Enviá el archivo como multipart/form-data');
  }
  const part = await request.file({ limits: { fileSize: MAX_IMPORT_DOCUMENT_SIZE } });
  if (!part) throw new BadRequestException('No se recibió ningún archivo');
  try {
    return { fileName: part.filename, data: await part.toBuffer() };
  } catch (error) {
    if (part.file.truncated) throw new BadRequestException('El archivo supera los 15 MB');
    throw error;
  }
}

@ApiTags('imports')
@Controller('imports')
@UseInterceptors(TransformInterceptor)
export class ImportsController {
  constructor(
    private readonly importsService: ImportsService,
    private readonly documentsService: ImportDocumentsService,
  ) {}

  @Post()
  create(@Body() createImportDto: CreateImportDto) {
    return this.importsService.create(createImportDto);
  }

  @Get()
  @ApiOperation({ summary: 'Get all imports with optional filters' })
  @ApiResponse({ status: 200, description: 'List of imports', type: [Import] })
  findAll(@Query() filters: FilterImportsDto): Promise<PaginatedResult<Import>> {
    return this.importsService.findAll(filters);
  }

  @Post('read-broker-invoice')
  @ApiOperation({ summary: 'Leer los datos de una factura del despachante (no guarda nada)' })
  @ApiConsumes('multipart/form-data')
  async readBrokerInvoice(@Req() req: FastifyRequest) {
    const { data } = await readUpload(req);
    const text = await readPdfText(data);
    if (!text) throw new BadRequestException('No se pudo leer el PDF: parece escaneado o está dañado');
    const invoice = parseBrokerInvoice(text);
    if (!invoice) throw new BadRequestException('No parece una factura del despachante');
    return invoice;
  }

  @Post(':id/close')
  @ApiOperation({ summary: 'Cerrar la carpeta' })
  close(@Param('id', ParseIntPipe) id: number) {
    return this.importsService.setClosed(id, true);
  }

  @Post(':id/reopen')
  @ApiOperation({ summary: 'Reabrir la carpeta' })
  reopen(@Param('id', ParseIntPipe) id: number) {
    return this.importsService.setClosed(id, false);
  }

  @Get(':id/documents')
  @ApiOperation({ summary: 'PDF guardados en la carpeta' })
  documents(@Param('id', ParseIntPipe) id: number) {
    return this.documentsService.findAll(id);
  }

  @Post(':id/documents')
  @ApiOperation({ summary: 'Guardar un PDF en la carpeta' })
  @ApiConsumes('multipart/form-data')
  async addDocument(
    @Param('id', ParseIntPipe) id: number,
    @Query('type') type: string,
    @Req() req: FastifyRequest,
  ) {
    return this.documentsService.add(id, type, await readUpload(req));
  }

  @Get(':id/documents/:documentId/file')
  @ApiOperation({ summary: 'Archivo PDF' })
  async documentFile(
    @Param('id', ParseIntPipe) id: number,
    @Param('documentId', ParseIntPipe) documentId: number,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const document = await this.documentsService.getFile(id, documentId);
    reply.header('Content-Type', 'application/pdf');
    reply.header('Content-Disposition', `inline; filename="${encodeURIComponent(document.fileName)}"`);
    reply.send(document.fileData);
  }

  @Delete(':id/documents/:documentId')
  removeDocument(
    @Param('id', ParseIntPipe) id: number,
    @Param('documentId', ParseIntPipe) documentId: number,
  ) {
    return this.documentsService.remove(id, documentId);
  }

  @Get('next-folder')
  @ApiOperation({ summary: 'Número que le toca a la próxima carpeta' })
  async nextFolder() {
    return { folder: await this.importsService.nextFolder() };
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.importsService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateImportDto: UpdateImportDto) {
    return this.importsService.update(+id, updateImportDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.importsService.remove(+id);
  }
}

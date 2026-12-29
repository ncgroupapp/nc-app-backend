import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Import } from './import.entity';

export const IMPORT_DOCUMENT_TYPES = ['factura_despachante', 'factura_mercaderia', 'otro'] as const;
export type ImportDocumentType = (typeof IMPORT_DOCUMENT_TYPES)[number];

/** A PDF kept in an import folder (customs broker invoice, merchandise invoice...). */
@Entity('import_documents')
export class ImportDocument {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  importId!: number;

  @ManyToOne(() => Import, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'importId' })
  import?: Import;

  @Column({ type: 'varchar', length: 30 })
  type!: ImportDocumentType;

  @Column({ type: 'varchar', length: 255 })
  fileName!: string;

  @Column({ type: 'int' })
  fileSize!: number;

  @Column({ type: 'bytea', select: false })
  fileData!: Buffer;

  @CreateDateColumn()
  createdAt!: Date;
}

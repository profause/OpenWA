import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Session } from '../../session/entities/session.entity';
import { jsonColumnType } from '../../../common/utils/column-types';

/** What a stored template renders to. */
export enum TemplateType {
  /** A plain text message: header + body + footer joined with blank lines. */
  TEXT = 'text',
  /** A whatsapp-web.js List message: body plus titled sections of selectable rows. */
  LIST = 'list',
  /** A whatsapp-web.js Buttons message: body plus up to three reply buttons. */
  BUTTONS = 'buttons',
}

/** One selectable row of a LIST template. */
export interface TemplateListRow {
  /** Id echoed back when the row is picked; optional, the engine generates one when omitted. */
  id?: string;
  title: string;
  description?: string;
}

/** One titled group of rows of a LIST template. */
export interface TemplateListSection {
  /** Optional for a single-section list; whatsapp-web.js refuses more than one untitled section. */
  title?: string;
  rows: TemplateListRow[];
}

/** One reply button of a BUTTONS template. */
export interface TemplateButton {
  /** Id echoed back when the button is tapped; optional, the engine generates one when omitted. */
  id?: string;
  /** Label shown on the button. */
  body: string;
}

// One template name per session: makes resolve-by-name deterministic and rejects duplicates.
// Mirrored by the AddTemplateNameUnique migration for non-synchronize (Postgres / opted-out) DBs.
@Index('IDX_templates_session_name', ['sessionId', 'name'], { unique: true })
@Entity('templates')
export class Template {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // varchar (not uuid) to match the authoritative migration DDL and sessions.id; the data connection
  // runs synchronize:false, so a 'uuid' decorator here would only mislead schema diffs / a stray sync.
  @Column({ type: 'varchar' })
  sessionId!: string;

  @ManyToOne(() => Session, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sessionId' })
  session!: Session;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  /**
   * What this template renders to. Existing rows keep the `text` default, so a deployment that
   * predates LIST templates behaves exactly as before.
   */
  @Column({ type: 'varchar', default: TemplateType.TEXT })
  type!: TemplateType;

  @Column({ type: 'text' })
  body!: string;

  @Column({ type: 'text', nullable: true })
  header!: string | null;

  @Column({ type: 'text', nullable: true })
  footer!: string | null;

  /** Label of the button that opens a LIST template's sections. Null for TEXT templates. */
  @Column({ type: 'text', nullable: true })
  buttonText!: string | null;

  /**
   * Sections and rows of a LIST template, rendered with the same `{{variable}}` placeholders as the
   * body. Stored as simple-json (TEXT on both dialects); null for TEXT templates.
   */
  @Column({ type: jsonColumnType(), nullable: true })
  sections!: TemplateListSection[] | null;

  /**
   * Reply buttons of a BUTTONS template, rendered with the same `{{variable}}` placeholders as the
   * body. Stored as simple-json (TEXT on both dialects); null for TEXT and LIST templates.
   */
  @Column({ type: jsonColumnType(), nullable: true })
  buttons!: TemplateButton[] | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}

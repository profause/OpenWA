import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Template, TemplateButton, TemplateListSection, TemplateType } from './entities/template.entity';
import { Session } from '../session/entities/session.entity';
import { CreateTemplateDto, UpdateTemplateDto } from './dto';
import { createLogger } from '../../common/services/logger.service';
import { isUniqueViolation } from '../../common/utils/db-errors';

/** WhatsApp's interactive-message limits, enforced so a bad template fails at write time. */
const INTERACTIVE_TITLE_MAX_LENGTH = 60;
const INTERACTIVE_FOOTER_MAX_LENGTH = 60;
const LIST_ROWS_TOTAL_MAX = 10;
const BUTTONS_MAX = 3;
const BUTTON_BODY_MAX_LENGTH = 20;

/** The fields that define a template's sendable shape, merged across create/update. */
interface TemplateShape {
  type: TemplateType;
  header: string | null;
  footer: string | null;
  buttonText: string | null;
  sections: TemplateListSection[] | null;
  buttons: TemplateButton[] | null;
}

@Injectable()
export class TemplateService {
  private readonly logger = createLogger('TemplateService');

  constructor(
    @InjectRepository(Template, 'data')
    private readonly templateRepository: Repository<Template>,
    @InjectRepository(Session, 'data')
    private readonly sessionRepository: Repository<Session>,
  ) {}

  /**
   * Reject a template whose type does not match its fields: a `text` template carrying interactive
   * fields (they would be stored but never sent), or a `list`/`buttons` template missing the ones its
   * engine call needs.
   *
   * whatsapp-web.js throws `[LT02]`-`[LT05]` and `[BT01]` as bare strings for these shapes, silently
   * keeps only the first three buttons and first ten rows, and WhatsApp truncates button labels; all
   * of it is caught while the template is being written rather than at send time.
   */
  private assertTemplateShape(shape: TemplateShape): void {
    if (shape.type === TemplateType.TEXT) {
      for (const [field, value] of [
        ['buttonText', shape.buttonText],
        ['sections', shape.sections],
        ['buttons', shape.buttons],
      ] as const) {
        if (value !== null) {
          throw new BadRequestException(`A 'text' template cannot have ${field}; set type to 'list' or 'buttons'`);
        }
      }
      return;
    }

    if (shape.header !== null && shape.header.length > INTERACTIVE_TITLE_MAX_LENGTH) {
      throw new BadRequestException(
        `A '${shape.type}' template header is the message title and is limited to ${INTERACTIVE_TITLE_MAX_LENGTH} characters`,
      );
    }
    if (shape.footer !== null && shape.footer.length > INTERACTIVE_FOOTER_MAX_LENGTH) {
      throw new BadRequestException(
        `A '${shape.type}' template footer is limited to ${INTERACTIVE_FOOTER_MAX_LENGTH} characters`,
      );
    }

    if (shape.type === TemplateType.LIST) {
      if (shape.buttons !== null) {
        throw new BadRequestException("A 'list' template cannot have buttons; set type to 'buttons' to use it");
      }
      if (shape.buttonText === null || shape.buttonText.length === 0) {
        throw new BadRequestException("A 'list' template requires buttonText");
      }
      if (shape.sections === null || shape.sections.length === 0) {
        throw new BadRequestException("A 'list' template requires at least one section");
      }
      if (shape.sections.length > 1 && shape.sections.some(section => !section.title)) {
        throw new BadRequestException('A list with more than one section must title every section');
      }
      const totalRows = shape.sections.reduce((sum, section) => sum + section.rows.length, 0);
      if (totalRows > LIST_ROWS_TOTAL_MAX) {
        throw new BadRequestException(
          `A list may carry at most ${LIST_ROWS_TOTAL_MAX} rows across all sections (got ${totalRows})`,
        );
      }
      return;
    }

    if (shape.type === TemplateType.BUTTONS) {
      if (shape.buttonText !== null) {
        throw new BadRequestException("A 'buttons' template cannot have buttonText; that field belongs to 'list'");
      }
      if (shape.sections !== null) {
        throw new BadRequestException("A 'buttons' template cannot have sections; set type to 'list' to use it");
      }
      if (shape.buttons === null || shape.buttons.length === 0) {
        throw new BadRequestException("A 'buttons' template requires at least one button");
      }
      if (shape.buttons.length > BUTTONS_MAX) {
        throw new BadRequestException(`WhatsApp shows at most ${BUTTONS_MAX} buttons on a message`);
      }
      if (shape.buttons.some(button => !button.body || button.body.length > BUTTON_BODY_MAX_LENGTH)) {
        throw new BadRequestException(
          `Every button needs a body (its label) of at most ${BUTTON_BODY_MAX_LENGTH} characters`,
        );
      }
    }
  }

  async create(sessionId: string, dto: CreateTemplateDto): Promise<Template> {
    // The templates.sessionId FK turns a missing session into a driver error (500) at save time;
    // check first so the caller gets a truthful 404.
    if (!(await this.sessionRepository.exists({ where: { id: sessionId } }))) {
      throw new NotFoundException(`Session with id '${sessionId}' not found`);
    }
    const type = dto.type ?? TemplateType.TEXT;
    const buttonText = dto.buttonText ?? null;
    const sections = dto.sections ?? null;
    const buttons = dto.buttons ?? null;
    this.assertTemplateShape({
      type,
      header: dto.header ?? null,
      footer: dto.footer ?? null,
      buttonText,
      sections,
      buttons,
    });

    const template = this.templateRepository.create({
      sessionId,
      name: dto.name,
      type,
      body: dto.body,
      header: dto.header ?? null,
      footer: dto.footer ?? null,
      buttonText,
      sections,
      buttons,
    });

    try {
      // No transaction of its own: on SQLite's single shared connection the rollback of the unique
      // violation handled below would also discard what other callers wrote while it was open.
      const saved = await this.templateRepository.save(template, { transaction: false });
      this.logger.log('Template created', { sessionId, templateId: saved.id, name: saved.name, type: saved.type });
      return saved;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException(`A template named '${dto.name}' already exists for this session`);
      }
      throw err;
    }
  }

  async findBySession(sessionId: string): Promise<Template[]> {
    return this.templateRepository.find({
      where: { sessionId },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(sessionId: string, id: string): Promise<Template> {
    // PostgreSQL rejects a NUL in a bound text parameter (a 500), and ids are server-generated uuids, so
    // none can match: answer 404 without querying. Covers the :id routes and resolve() by id.
    const template = id.includes('\u0000') ? null : await this.templateRepository.findOne({ where: { id, sessionId } });
    if (!template) {
      throw new NotFoundException(`Template with id '${id}' not found`);
    }
    return template;
  }

  /**
   * Resolve a template for a session by id or by name. Throws NotFoundException when the identifier
   * matches nothing, BadRequestException when neither is given. Used by the send-template message flow.
   */
  async resolve(sessionId: string, identifier: { templateId?: string; templateName?: string }): Promise<Template> {
    const { templateId, templateName } = identifier;

    if (templateId) {
      return this.findOne(sessionId, templateId);
    }

    if (templateName) {
      // PostgreSQL rejects a NUL in a bound text parameter (a 500), and the write DTOs refuse one, so no
      // stored name can match: answer 404 without querying.
      if (templateName.includes('\u0000')) {
        throw new NotFoundException(`Template with name '${templateName}' not found`);
      }
      // Order by createdAt ASC so resolution is deterministic if more than one row shares a name
      // (possible only on a DB predating the unique index); the migration keeps the earliest too.
      const template = await this.templateRepository.findOne({
        where: { name: templateName, sessionId },
        order: { createdAt: 'ASC' },
      });
      if (!template) {
        throw new NotFoundException(`Template with name '${templateName}' not found`);
      }
      return template;
    }

    throw new BadRequestException('Either templateId or templateName must be provided');
  }

  async update(sessionId: string, id: string, dto: UpdateTemplateDto): Promise<Template> {
    const template = await this.findOne(sessionId, id);

    const patch: Partial<
      Pick<Template, 'name' | 'type' | 'body' | 'header' | 'footer' | 'buttonText' | 'sections' | 'buttons'>
    > = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.body !== undefined) patch.body = dto.body;
    if (dto.header !== undefined) patch.header = dto.header;
    if (dto.footer !== undefined) patch.footer = dto.footer;

    // Work out the post-patch shape first, so validation judges what will actually be stored. A field
    // the new type cannot use reads as null unless the caller supplied it, which is what makes a
    // supplied one a 400 rather than something silently dropped.
    const nextType = dto.type ?? template.type;
    const keepsField = (field: 'buttonText' | 'sections' | 'buttons'): boolean =>
      field === 'buttonText'
        ? nextType === TemplateType.LIST
        : field === 'sections'
          ? nextType === TemplateType.LIST
          : nextType === TemplateType.BUTTONS;

    const nextButtonText =
      dto.buttonText !== undefined ? dto.buttonText : keepsField('buttonText') ? template.buttonText : null;
    const nextSections = dto.sections !== undefined ? dto.sections : keepsField('sections') ? template.sections : null;
    const nextButtons = dto.buttons !== undefined ? dto.buttons : keepsField('buttons') ? template.buttons : null;

    if (dto.type !== undefined) patch.type = dto.type;
    if (dto.buttonText !== undefined) patch.buttonText = dto.buttonText;
    if (dto.sections !== undefined) patch.sections = dto.sections;
    if (dto.buttons !== undefined) patch.buttons = dto.buttons;
    // Switching type CLEARS the fields the new type cannot use, so a stale config never survives the
    // switch. A caller that supplies them anyway is rejected by the shape check below.
    if (!keepsField('buttonText') && template.buttonText !== null) patch.buttonText = null;
    if (!keepsField('sections') && template.sections !== null) patch.sections = null;
    if (!keepsField('buttons') && template.buttons !== null) patch.buttons = null;
    if (Object.keys(patch).length === 0) return template;

    this.assertTemplateShape({
      type: nextType,
      header: patch.header !== undefined ? patch.header : template.header,
      footer: patch.footer !== undefined ? patch.footer : template.footer,
      buttonText: nextButtonText,
      sections: nextSections,
      buttons: nextButtons,
    });

    try {
      // Update only supplied fields, and never reinsert a concurrently deleted template.
      const result = await this.templateRepository.update({ id, sessionId }, patch);
      if (!result.affected) throw new NotFoundException(`Template with id '${id}' not found`);
      return await this.findOne(sessionId, id);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException(`A template named '${dto.name ?? template.name}' already exists for this session`);
      }
      throw err;
    }
  }

  async delete(sessionId: string, id: string): Promise<void> {
    const template = await this.findOne(sessionId, id);
    await this.templateRepository.remove(template, { transaction: false });
    this.logger.log('Template deleted', { sessionId, templateId: id });
  }
}

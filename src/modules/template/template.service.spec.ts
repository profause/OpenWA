import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { TemplateService } from './template.service';
import { Template, TemplateType } from './entities/template.entity';
import { Session, SessionStatus } from '../session/entities/session.entity';
import { renderTemplate } from '../../common/utils/template-render';

function createMockTemplate(overrides: Partial<Template> = {}): Template {
  return {
    id: 'tpl-uuid-1',
    sessionId: 'sess-1',
    name: 'order-confirmation',
    type: TemplateType.TEXT,
    body: 'Hi {{customer}}, order {{orderId}} shipped.',
    header: null,
    footer: null,
    buttonText: null,
    sections: null,
    buttons: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    session: undefined as unknown as Session,
    ...overrides,
  };
}

describe('TemplateService', () => {
  let service: TemplateService;
  let repository: jest.Mocked<Partial<Repository<Template>>>;
  let sessionRepository: { exists: jest.Mock };

  beforeEach(async () => {
    repository = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((data: Partial<Template>) => ({ id: 'tpl-uuid-1', ...data }) as Template),
      save: jest.fn().mockImplementation((tpl: Template) => Promise.resolve(tpl)),
      remove: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    sessionRepository = { exists: jest.fn().mockResolvedValue(true) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TemplateService,
        { provide: getRepositoryToken(Template, 'data'), useValue: repository },
        { provide: getRepositoryToken(Session, 'data'), useValue: sessionRepository },
      ],
    }).compile();

    service = module.get<TemplateService>(TemplateService);
  });

  // ── create ────────────────────────────────────────────────────────

  describe('create', () => {
    it('rejects a session that does not exist with 404 before touching the templates table', async () => {
      sessionRepository.exists.mockResolvedValue(false);

      await expect(service.create('ghost', { name: 'n', body: 'b' })).rejects.toThrow(
        new NotFoundException("Session with id 'ghost' not found"),
      );
      expect(sessionRepository.exists).toHaveBeenCalledWith({ where: { id: 'ghost' } });
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('should create a template with normalized null header/footer', async () => {
      await service.create('sess-1', { name: 'welcome', body: 'Hi {{name}}' });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 'sess-1',
          name: 'welcome',
          body: 'Hi {{name}}',
          header: null,
          footer: null,
        }),
      );
      expect(repository.save).toHaveBeenCalled();
    });

    it('should persist optional header and footer when provided', async () => {
      await service.create('sess-1', {
        name: 'promo',
        body: 'Buy now',
        header: 'OpenWA Store',
        footer: 'Reply STOP to opt out',
      });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ header: 'OpenWA Store', footer: 'Reply STOP to opt out' }),
      );
    });

    it('defaults a template with no type to text, with no list fields', async () => {
      await service.create('sess-1', { name: 'plain', body: 'Hi' });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: TemplateType.TEXT, buttonText: null, sections: null }),
      );
    });

    it('persists a list template with its button and sections', async () => {
      const sections = [{ title: 'Speed', rows: [{ id: 'std', title: 'Standard' }] }];

      await service.create('sess-1', {
        name: 'delivery',
        type: TemplateType.LIST,
        body: 'How would you like it?',
        buttonText: 'Choose',
        sections,
      });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: TemplateType.LIST, buttonText: 'Choose', sections }),
      );
    });

    it('persists a buttons template with its buttons', async () => {
      const buttons = [{ id: 'track', body: 'Track order' }, { body: 'Talk to us' }];

      await service.create('sess-1', {
        name: 'order-actions',
        type: TemplateType.BUTTONS,
        body: 'What next?',
        buttons,
      });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: TemplateType.BUTTONS, buttons, buttonText: null, sections: null }),
      );
    });

    it.each([
      [
        'a list without buttonText',
        { name: 'l', type: TemplateType.LIST, body: 'b', sections: [{ rows: [{ title: 'A' }] }] },
        'requires buttonText',
      ],
      [
        'a list without sections',
        { name: 'l', type: TemplateType.LIST, body: 'b', buttonText: 'Go' },
        'at least one section',
      ],
      [
        'a list with two untitled sections',
        {
          name: 'l',
          type: TemplateType.LIST,
          body: 'b',
          buttonText: 'Go',
          sections: [{ rows: [{ title: 'A' }] }, { rows: [{ title: 'B' }] }],
        },
        'must title every section',
      ],
      [
        'a list with more than ten rows',
        {
          name: 'l',
          type: TemplateType.LIST,
          body: 'b',
          buttonText: 'Go',
          sections: [{ title: 'S', rows: Array.from({ length: 11 }, (_, i) => ({ title: `R${i}` })) }],
        },
        'at most 10 rows',
      ],
      [
        'a buttons template without buttons',
        { name: 'b', type: TemplateType.BUTTONS, body: 'b' },
        'at least one button',
      ],
      [
        'a buttons template with four buttons',
        {
          name: 'b',
          type: TemplateType.BUTTONS,
          body: 'b',
          buttons: [{ body: 'A' }, { body: 'B' }, { body: 'C' }, { body: 'D' }],
        },
        'at most 3 buttons',
      ],
      [
        'a buttons template with an over-long label',
        { name: 'b', type: TemplateType.BUTTONS, body: 'b', buttons: [{ body: 'a'.repeat(21) }] },
        'at most 20 characters',
      ],
      [
        'a buttons template carrying list sections',
        {
          name: 'b',
          type: TemplateType.BUTTONS,
          body: 'b',
          buttons: [{ body: 'A' }],
          sections: [{ rows: [{ title: 'R' }] }],
        },
        'cannot have sections',
      ],
      [
        'a list template carrying buttons',
        {
          name: 'l',
          type: TemplateType.LIST,
          body: 'b',
          buttonText: 'Go',
          sections: [{ rows: [{ title: 'A' }] }],
          buttons: [{ body: 'A' }],
        },
        'cannot have buttons',
      ],
      ['a text template with buttonText', { name: 't', body: 'b', buttonText: 'Go' }, 'cannot have buttonText'],
      [
        'a text template with sections',
        { name: 't', body: 'b', sections: [{ rows: [{ title: 'A' }] }] },
        'cannot have sections',
      ],
    ])('rejects %s with 400', async (_label, dto, message) => {
      await expect(service.create('sess-1', dto as never)).rejects.toThrow(message);
      expect(repository.save).not.toHaveBeenCalled();
    });
  });

  // ── findBySession ─────────────────────────────────────────────────

  describe('findBySession', () => {
    it('should list templates for a session ordered by createdAt DESC', async () => {
      (repository.find as jest.Mock).mockResolvedValue([createMockTemplate()]);

      const result = await service.findBySession('sess-1');

      expect(repository.find).toHaveBeenCalledWith({ where: { sessionId: 'sess-1' }, order: { createdAt: 'DESC' } });
      expect(result).toHaveLength(1);
    });
  });

  // ── findOne ───────────────────────────────────────────────────────

  describe('findOne', () => {
    it('should return a template scoped to the session', async () => {
      const template = createMockTemplate();
      (repository.findOne as jest.Mock).mockResolvedValue(template);

      const result = await service.findOne('sess-1', 'tpl-uuid-1');

      expect(repository.findOne).toHaveBeenCalledWith({ where: { id: 'tpl-uuid-1', sessionId: 'sess-1' } });
      expect(result).toBe(template);
    });

    it('should throw NotFoundException when the template does not exist', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.findOne('sess-1', 'missing')).rejects.toThrow(NotFoundException);
    });
  });

  // ── resolve ───────────────────────────────────────────────────────

  describe('resolve', () => {
    it('should resolve by templateId', async () => {
      const template = createMockTemplate();
      (repository.findOne as jest.Mock).mockResolvedValue(template);

      const result = await service.resolve('sess-1', { templateId: 'tpl-uuid-1' });

      expect(repository.findOne).toHaveBeenCalledWith({ where: { id: 'tpl-uuid-1', sessionId: 'sess-1' } });
      expect(result).toBe(template);
    });

    it('should resolve by templateName deterministically (earliest first)', async () => {
      const template = createMockTemplate();
      (repository.findOne as jest.Mock).mockResolvedValue(template);

      const result = await service.resolve('sess-1', { templateName: 'order-confirmation' });

      // Order by createdAt ASC so resolve-by-name is deterministic even before the unique index is
      // enforced (and after, there is only one row anyway).
      expect(repository.findOne).toHaveBeenCalledWith({
        where: { name: 'order-confirmation', sessionId: 'sess-1' },
        order: { createdAt: 'ASC' },
      });
      expect(result).toBe(template);
    });

    it('should throw NotFoundException when name does not resolve', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.resolve('sess-1', { templateName: 'nope' })).rejects.toThrow(NotFoundException);
    });

    // PostgreSQL refuses a NUL in a bound text parameter, so the query would fail as a 500. No stored
    // name can hold one (the write DTOs refuse it), so the lookup answers 404 without querying.
    it('should throw NotFoundException for a name containing NUL without querying', async () => {
      await expect(service.resolve('sess-1', { templateName: 'promo\u0000' })).rejects.toThrow(NotFoundException);
      expect(repository.findOne).not.toHaveBeenCalled();
    });

    // Ids are server-generated uuids, so none holds a NUL; the id lookup answers 404 the same way.
    it('should throw NotFoundException for an id containing NUL without querying', async () => {
      await expect(service.resolve('sess-1', { templateId: 'abc\u0000' })).rejects.toThrow(NotFoundException);
      await expect(service.findOne('sess-1', 'abc\u0000')).rejects.toThrow(NotFoundException);
      expect(repository.findOne).not.toHaveBeenCalled();
    });

    // A malformed request, not a missing resource: a client reading 404 as "template deleted" would
    // take the wrong branch.
    it('should throw BadRequestException when neither id nor name is provided', async () => {
      await expect(service.resolve('sess-1', {})).rejects.toThrow(BadRequestException);
    });
  });

  // ── update ────────────────────────────────────────────────────────

  describe('update', () => {
    it('should update only the provided fields', async () => {
      const template = createMockTemplate();
      (repository.findOne as jest.Mock).mockResolvedValue(template);

      await service.update('sess-1', 'tpl-uuid-1', { body: 'Updated body' });

      expect(repository.update).toHaveBeenCalledWith(
        { id: 'tpl-uuid-1', sessionId: 'sess-1' },
        { body: 'Updated body' },
      );
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException for an unknown template', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.update('sess-1', 'missing', { body: 'x' })).rejects.toThrow(NotFoundException);
    });

    it('clears buttonText and sections when a list template is switched to text', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(
        createMockTemplate({
          type: TemplateType.LIST,
          buttonText: 'Choose',
          sections: [{ title: 'S', rows: [{ title: 'A' }] }],
        }),
      );

      await service.update('sess-1', 'tpl-uuid-1', { type: TemplateType.TEXT });

      expect(repository.update).toHaveBeenCalledWith(
        { id: 'tpl-uuid-1', sessionId: 'sess-1' },
        { type: TemplateType.TEXT, buttonText: null, sections: null },
      );
    });

    it('clears list fields when a list template is switched to buttons', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(
        createMockTemplate({
          type: TemplateType.LIST,
          buttonText: 'Choose',
          sections: [{ title: 'S', rows: [{ title: 'A' }] }],
        }),
      );

      await service.update('sess-1', 'tpl-uuid-1', {
        type: TemplateType.BUTTONS,
        buttons: [{ body: 'Track' }],
      });

      expect(repository.update).toHaveBeenCalledWith(
        { id: 'tpl-uuid-1', sessionId: 'sess-1' },
        {
          type: TemplateType.BUTTONS,
          buttons: [{ body: 'Track' }],
          buttonText: null,
          sections: null,
        },
      );
    });

    it('refuses a switch to buttons that leaves the stored list fields in place', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(
        createMockTemplate({
          type: TemplateType.LIST,
          buttonText: 'Choose',
          sections: [{ title: 'S', rows: [{ title: 'A' }] }],
        }),
      );

      await expect(service.update('sess-1', 'tpl-uuid-1', { type: TemplateType.BUTTONS })).rejects.toThrow(
        'at least one button',
      );
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('refuses a text template that supplies list fields instead of silently dropping them', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(createMockTemplate());

      await expect(service.update('sess-1', 'tpl-uuid-1', { buttonText: 'Go' })).rejects.toThrow(
        'cannot have buttonText',
      );
      expect(repository.update).not.toHaveBeenCalled();
    });
  });

  // ── delete ────────────────────────────────────────────────────────

  describe('delete', () => {
    it('should remove an existing template', async () => {
      const template = createMockTemplate();
      (repository.findOne as jest.Mock).mockResolvedValue(template);

      await service.delete('sess-1', 'tpl-uuid-1');

      expect(repository.remove).toHaveBeenCalledWith(template, { transaction: false });
    });

    it('should throw NotFoundException when deleting a missing template', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.delete('sess-1', 'missing')).rejects.toThrow(NotFoundException);
    });
  });

  // ── name uniqueness (one name per session) ────────────────────────

  describe('name uniqueness', () => {
    const uniqueViolation = (): Error =>
      Object.assign(new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed: templates.sessionId, templates.name'), {
        code: 'SQLITE_CONSTRAINT',
      });

    it('translates a duplicate-name violation on create into 409 Conflict', async () => {
      (repository.save as jest.Mock).mockRejectedValueOnce(uniqueViolation());
      await expect(service.create('sess-1', { name: 'dup', body: 'x' })).rejects.toThrow(ConflictException);
    });

    it('translates a duplicate-name violation on update into 409 Conflict', async () => {
      (repository.findOne as jest.Mock).mockResolvedValue(createMockTemplate());
      (repository.update as jest.Mock).mockRejectedValueOnce(uniqueViolation());
      await expect(service.update('sess-1', 'tpl-uuid-1', { name: 'dup' })).rejects.toThrow(ConflictException);
    });

    it('rethrows a non-uniqueness DB error unchanged', async () => {
      (repository.save as jest.Mock).mockRejectedValueOnce(new Error('disk I/O error'));
      await expect(service.create('sess-1', { name: 'x', body: 'y' })).rejects.toThrow('disk I/O error');
    });
  });
});

// ── renderTemplate (shared utility) ───────────────────────────────────

describe('renderTemplate', () => {
  it('should substitute known {{key}} placeholders', () => {
    const result = renderTemplate('Hi {{name}}, your code is {{code}}.', { name: 'Alice', code: '1234' });
    expect(result).toBe('Hi Alice, your code is 1234.');
  });

  it('should leave unmatched placeholders literal', () => {
    const result = renderTemplate('Hi {{name}}, ref {{missing}}.', { name: 'Bob' });
    expect(result).toBe('Hi Bob, ref {{missing}}.');
  });

  it('should tolerate surrounding whitespace inside the braces', () => {
    const result = renderTemplate('Hello {{ name }}', { name: 'Carol' });
    expect(result).toBe('Hello Carol');
  });

  it('should default to an empty vars map and leave all placeholders literal', () => {
    expect(renderTemplate('Order {{id}}')).toBe('Order {{id}}');
  });

  it('should treat a null variable value as missing (left literal)', () => {
    const result = renderTemplate('Hi {{name}}', { name: null as unknown as string });
    expect(result).toBe('Hi {{name}}');
  });

  it('should coerce non-string values to string', () => {
    const result = renderTemplate('Count: {{n}}', { n: 7 as unknown as string });
    expect(result).toBe('Count: 7');
  });

  it('should render a body at the maximum supported length without truncation', () => {
    // The DTO caps body length at 4096; the renderer itself imposes no cap and
    // must return content of the same magnitude when no placeholders are present.
    const body = 'x'.repeat(4096);
    expect(renderTemplate(body, {})).toHaveLength(4096);
  });
});

describe('TemplateService.delete beside other writes on one SQLite connection', () => {
  it('does not roll back a concurrent sibling write when remove fails after the write', async () => {
    const ds = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [Session, Template],
      synchronize: true,
    }).initialize();
    try {
      const sessions = ds.getRepository(Session);
      await sessions.save({ id: 'sessA', name: 'sessA', status: SessionStatus.READY, config: {} });
      await sessions.save({ id: 'sessB', name: 'sessB', status: SessionStatus.READY, config: {} });
      const svc = new TemplateService(ds.getRepository(Template), sessions);
      const tpl = await svc.create('sessA', { name: 't1', body: 'hi' });

      let beside = Promise.resolve();
      ds.subscribers.push({
        listenTo: () => Template,
        beforeRemove: () => {
          beside = (async () => {
            await sessions.update('sessB', { status: SessionStatus.FAILED });
          })();
          throw new Error('abort template remove');
        },
      });

      await expect(svc.delete('sessA', tpl.id)).rejects.toThrow('abort template remove');
      await beside;
      expect((await sessions.findOneByOrFail({ id: 'sessB' })).status).toBe(SessionStatus.FAILED);
    } finally {
      await ds.destroy();
    }
  });
});

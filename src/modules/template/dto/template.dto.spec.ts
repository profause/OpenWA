import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateTemplateDto, UpdateTemplateDto } from './template.dto';
import { GLOBAL_VALIDATION_OPTIONS } from '../../../config/app-validation';

describe('UpdateTemplateDto', () => {
  const pipe = new ValidationPipe(GLOBAL_VALIDATION_OPTIONS);
  const through = (value: object): Promise<unknown> =>
    pipe.transform(value, { type: 'body', metatype: UpdateTemplateDto });

  it('accepts a partial update that leaves name and body out', async () => {
    await expect(through({ footer: 'bye' })).resolves.toMatchObject({ footer: 'bye' });
  });

  // name and body are NOT NULL columns: an explicit null that passed validation reached save() and
  // answered 500.
  it.each(['name', 'body'])('rejects an explicit null %s', async field => {
    await expect(through({ [field]: null })).rejects.toBeInstanceOf(BadRequestException);
  });

  // header and footer are nullable columns, and @IsOptional skips null as well as undefined, so an
  // explicit null reaches update() and clears the stored value. docs/06 documents that; pin it here
  // so the table and the behaviour cannot drift apart.
  it.each(['header', 'footer'])('accepts an explicit null %s, which clears the stored value', async field => {
    await expect(through({ [field]: null })).resolves.toEqual({ [field]: null });
  });
});

// The name column is varchar(100), which PostgreSQL counts in code points. A length check that folds
// a presentation selector (U+FE0F) into the character before it let 200 code points through, and the
// INSERT then failed as a 500.
describe('template name length', () => {
  const pipe = new ValidationPipe(GLOBAL_VALIDATION_OPTIONS);
  const emoji = '\u2714\uFE0F';

  it.each([
    ['create', CreateTemplateDto, { body: 'hi' }],
    ['update', UpdateTemplateDto, {}],
  ])('%s counts the name in code points', async (_label, metatype, rest) => {
    const through = (name: string): Promise<unknown> => pipe.transform({ ...rest, name }, { type: 'body', metatype });
    await expect(through(emoji.repeat(100))).rejects.toBeInstanceOf(BadRequestException);
    await expect(through(emoji.repeat(50))).resolves.toMatchObject({ name: emoji.repeat(50) });
    await expect(through('a'.repeat(100))).resolves.toMatchObject({ name: 'a'.repeat(100) });
    await expect(through('a'.repeat(101))).rejects.toBeInstanceOf(BadRequestException);
  });
});

// PostgreSQL text and varchar columns cannot hold U+0000, so a value carrying one passed validation and
// then failed the INSERT or UPDATE as a 500.
describe('template text fields', () => {
  const pipe = new ValidationPipe(GLOBAL_VALIDATION_OPTIONS);
  const valid = { name: 'welcome', body: 'hi', header: 'top', footer: 'bottom' };

  it.each([
    ['create', CreateTemplateDto],
    ['update', UpdateTemplateDto],
  ])('%s rejects a NUL character in any text field', async (_label, metatype) => {
    for (const field of ['name', 'body', 'header', 'footer']) {
      await expect(
        pipe.transform({ ...valid, [field]: 'a\u0000b' }, { type: 'body', metatype }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(pipe.transform(valid, { type: 'body', metatype })).resolves.toMatchObject(valid);
  });
});

// A list template's own fields carry WhatsApp's limits. whatsapp-web.js validates none of them, so a
// value over a limit was stored and then silently dropped or truncated at send time.
describe('list template fields', () => {
  const pipe = new ValidationPipe(GLOBAL_VALIDATION_OPTIONS);
  const through = (value: object): Promise<unknown> =>
    pipe.transform(value, { type: 'body', metatype: CreateTemplateDto });
  const list = (overrides: object = {}): object => ({
    name: 'delivery',
    type: 'list',
    body: 'How would you like it?',
    buttonText: 'Choose',
    sections: [{ title: 'Speed', rows: [{ title: 'Standard' }] }],
    ...overrides,
  });

  it('accepts a well-formed list template, and coerces nested rows', async () => {
    await expect(through(list())).resolves.toMatchObject({
      type: 'list',
      buttonText: 'Choose',
      sections: [{ title: 'Speed', rows: [{ title: 'Standard' }] }],
    });
  });

  it.each(['text', 'list'])('accepts type %s', async type => {
    await expect(through(list({ type }))).resolves.toMatchObject({ type });
  });

  it('rejects an unknown type', async () => {
    await expect(through(list({ type: 'carousel' }))).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['buttonText', 'a'.repeat(21)],
    ['buttonText', ''],
  ])('rejects buttonText %p at length %p', async (field, value) => {
    await expect(through(list({ [field]: value }))).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['a section title over 24 chars', { sections: [{ title: 'a'.repeat(25), rows: [{ title: 'A' }] }] }],
    ['a row title over 24 chars', { sections: [{ title: 'S', rows: [{ title: 'a'.repeat(25) }] }] }],
    [
      'a row description over 72 chars',
      { sections: [{ title: 'S', rows: [{ title: 'A', description: 'a'.repeat(73) }] }] },
    ],
    ['a row id over 200 chars', { sections: [{ title: 'S', rows: [{ id: 'a'.repeat(201), title: 'A' }] }] }],
    [
      'more than 10 sections',
      { sections: Array.from({ length: 11 }, (_, i) => ({ title: `S${i}`, rows: [{ title: 'A' }] })) },
    ],
    ['a section with no rows', { sections: [{ title: 'S', rows: [] }] }],
    [
      'more than 10 rows in one section',
      { sections: [{ title: 'S', rows: Array.from({ length: 11 }, (_, i) => ({ title: `R${i}` })) }] },
    ],
    ['a row without a title', { sections: [{ title: 'S', rows: [{ description: 'no title' }] }] }],
    ['no sections at all', { sections: [] }],
  ])('rejects %s', async (_label, overrides) => {
    await expect(through(list(overrides))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a single untitled section', async () => {
    await expect(through(list({ sections: [{ rows: [{ title: 'A' }] }] }))).resolves.toMatchObject({
      sections: [{ rows: [{ title: 'A' }] }],
    });
  });
});

// WhatsApp shows at most three reply buttons and truncates a label past 20 characters; whatsapp-web.js
// silently drops the extra buttons, so an over-long list was stored and sent truncated.
describe('buttons template fields', () => {
  const pipe = new ValidationPipe(GLOBAL_VALIDATION_OPTIONS);
  const through = (value: object): Promise<unknown> =>
    pipe.transform(value, { type: 'body', metatype: CreateTemplateDto });
  const buttons = (overrides: object = {}): object => ({
    name: 'order-actions',
    type: 'buttons',
    body: 'What would you like to do?',
    buttons: [{ id: 'track', body: 'Track order' }],
    ...overrides,
  });

  it('accepts a well-formed buttons template and coerces the nested buttons', async () => {
    await expect(through(buttons())).resolves.toMatchObject({
      type: 'buttons',
      buttons: [{ id: 'track', body: 'Track order' }],
    });
  });

  it('accepts exactly three buttons', async () => {
    await expect(through(buttons({ buttons: [{ body: 'A' }, { body: 'B' }, { body: 'C' }] }))).resolves.toMatchObject({
      buttons: [{ body: 'A' }, { body: 'B' }, { body: 'C' }],
    });
  });

  it.each([
    ['no buttons', { buttons: [] }],
    ['four buttons', { buttons: [{ body: 'A' }, { body: 'B' }, { body: 'C' }, { body: 'D' }] }],
    ['an empty label', { buttons: [{ body: '' }] }],
    ['a label over 20 chars', { buttons: [{ body: 'a'.repeat(21) }] }],
    ['a button id over 200 chars', { buttons: [{ id: 'a'.repeat(201), body: 'A' }] }],
    ['a button without a body', { buttons: [{ id: 'x' }] }],
  ])('rejects %s', async (_label, overrides) => {
    await expect(through(buttons(overrides))).rejects.toBeInstanceOf(BadRequestException);
  });
});

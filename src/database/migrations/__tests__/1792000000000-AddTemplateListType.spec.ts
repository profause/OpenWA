import { DataSource } from 'typeorm';
import { AddTemplates1779840000000 } from '../1779840000000-AddTemplates';
import { AddTemplateListType1792000000000 } from '../1792000000000-AddTemplateListType';

describe('AddTemplateListType migration', () => {
  let ds: DataSource;

  beforeEach(async () => {
    ds = new DataSource({ type: 'better-sqlite3', database: ':memory:' });
    await ds.initialize();
  });

  afterEach(async () => {
    await ds.destroy();
  });

  it('adds the list columns, keeps existing rows as text, and drops list templates with the columns', async () => {
    const runner = ds.createQueryRunner();
    // The templates FK references sessions; create a minimal parent table so the FK is satisfiable.
    await runner.query(`CREATE TABLE "sessions" ("id" varchar PRIMARY KEY NOT NULL)`);
    await runner.query(`INSERT INTO "sessions" ("id") VALUES ('s1')`);
    await new AddTemplates1779840000000().up(runner);
    await runner.query(
      `INSERT INTO "templates" ("id", "sessionId", "name", "body") VALUES ('t1', 's1', 'welcome', 'Hi')`,
    );
    const migration = new AddTemplateListType1792000000000();

    await migration.up(runner);
    await migration.up(runner); // idempotent
    expect(await runner.query(`SELECT "type", "buttonText", "sections" FROM "templates"`)).toEqual([
      { type: 'text', buttonText: null, sections: null },
    ]);

    await runner.query(
      `INSERT INTO "templates" ("id", "sessionId", "name", "body", "type", "buttonText", "sections") ` +
        `VALUES ('t2', 's1', 'delivery', 'Pick', 'list', 'Choose', '[]')`,
    );
    await migration.down(runner);
    expect(await runner.hasColumn('templates', 'type')).toBe(false);
    expect(await runner.hasColumn('templates', 'buttonText')).toBe(false);
    expect(await runner.hasColumn('templates', 'sections')).toBe(false);
    // A list template cannot render without its sections and button, so the rollback removes it.
    expect(await runner.query(`SELECT "id" FROM "templates"`)).toEqual([{ id: 't1' }]);
    await runner.release();
  });

  it('is a no-op without the table', async () => {
    const runner = ds.createQueryRunner();
    await expect(new AddTemplateListType1792000000000().up(runner)).resolves.toBeUndefined();
    await expect(new AddTemplateListType1792000000000().down(runner)).resolves.toBeUndefined();
    await runner.release();
  });
});

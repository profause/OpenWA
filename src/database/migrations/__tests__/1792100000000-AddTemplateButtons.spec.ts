import { DataSource } from 'typeorm';
import { AddTemplates1779840000000 } from '../1779840000000-AddTemplates';
import { AddTemplateListType1792000000000 } from '../1792000000000-AddTemplateListType';
import { AddTemplateButtons1792100000000 } from '../1792100000000-AddTemplateButtons';

describe('AddTemplateButtons migration', () => {
  let ds: DataSource;

  beforeEach(async () => {
    ds = new DataSource({ type: 'better-sqlite3', database: ':memory:' });
    await ds.initialize();
  });

  afterEach(async () => {
    await ds.destroy();
  });

  it('adds the buttons column, leaves other rows null, and drops buttons templates with it', async () => {
    const runner = ds.createQueryRunner();
    // The templates FK references sessions; create a minimal parent table so the FK is satisfiable.
    await runner.query(`CREATE TABLE "sessions" ("id" varchar PRIMARY KEY NOT NULL)`);
    await runner.query(`INSERT INTO "sessions" ("id") VALUES ('s1')`);
    await new AddTemplates1779840000000().up(runner);
    await new AddTemplateListType1792000000000().up(runner);
    await runner.query(
      `INSERT INTO "templates" ("id", "sessionId", "name", "body") VALUES ('t1', 's1', 'welcome', 'Hi')`,
    );
    const migration = new AddTemplateButtons1792100000000();

    await migration.up(runner);
    await migration.up(runner); // idempotent
    expect(await runner.query(`SELECT "type", "buttons" FROM "templates"`)).toEqual([{ type: 'text', buttons: null }]);

    await runner.query(
      `INSERT INTO "templates" ("id", "sessionId", "name", "body", "type", "buttons") ` +
        `VALUES ('t2', 's1', 'actions', 'Pick', 'buttons', '[{"body":"Track"}]')`,
    );
    await migration.down(runner);
    expect(await runner.hasColumn('templates', 'buttons')).toBe(false);
    // A buttons template cannot render without its buttons, so the rollback removes it.
    expect(await runner.query(`SELECT "id" FROM "templates"`)).toEqual([{ id: 't1' }]);
    await runner.release();
  });

  it('is a no-op without the table', async () => {
    const runner = ds.createQueryRunner();
    await expect(new AddTemplateButtons1792100000000().up(runner)).resolves.toBeUndefined();
    await expect(new AddTemplateButtons1792100000000().down(runner)).resolves.toBeUndefined();
    await runner.release();
  });
});

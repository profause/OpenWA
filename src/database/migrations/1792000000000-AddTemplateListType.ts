import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the LIST template type (`templates.type`, `templates.buttonText`, `templates.sections`).
 *
 * Existing rows keep rendering as plain text: `type` defaults to 'text' and the two list-only
 * columns stay null. Hand-authored because `synchronize` is off on the `data` connection for
 * Postgres; the `hasColumn` guards keep it idempotent where synchronize already added a column.
 */
export class AddTemplateListType1792000000000 implements MigrationInterface {
  name = 'AddTemplateListType1792000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('templates'))) return;

    if (!(await queryRunner.hasColumn('templates', 'type'))) {
      // NOT NULL with a default is a safe rewrite-free add on both dialects; every existing row is text.
      // The parentheses around the default match what TypeORM's schema builder renders for the entity's
      // `default: 'text'`; without them SQLite reports the column as drifted and wants a table rebuild.
      await queryRunner.query(`ALTER TABLE "templates" ADD COLUMN "type" varchar NOT NULL DEFAULT ('text')`);
    }
    if (!(await queryRunner.hasColumn('templates', 'buttonText'))) {
      await queryRunner.query(`ALTER TABLE "templates" ADD COLUMN "buttonText" text`);
    }
    if (!(await queryRunner.hasColumn('templates', 'sections'))) {
      // simple-json: TEXT on both dialects (see jsonColumnType()).
      await queryRunner.query(`ALTER TABLE "templates" ADD COLUMN "sections" text`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('templates'))) return;
    // List templates cannot render without their sections and button, so they are removed rather than
    // left behind as text templates that silently send only their body.
    await queryRunner.query(`DELETE FROM "templates" WHERE "type" = 'list'`);
    if (await queryRunner.hasColumn('templates', 'sections')) {
      await queryRunner.query(`ALTER TABLE "templates" DROP COLUMN "sections"`);
    }
    if (await queryRunner.hasColumn('templates', 'buttonText')) {
      await queryRunner.query(`ALTER TABLE "templates" DROP COLUMN "buttonText"`);
    }
    if (await queryRunner.hasColumn('templates', 'type')) {
      await queryRunner.query(`ALTER TABLE "templates" DROP COLUMN "type"`);
    }
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the BUTTONS template type (`templates.buttons`).
 *
 * `type` already exists from AddTemplateListType and is a free-form varchar, so no change is needed
 * there: existing rows keep whatever type they carry. `buttons` is null for every non-buttons row.
 * Hand-authored because `synchronize` is off on the `data` connection for Postgres; the `hasColumn`
 * guard keeps it idempotent where synchronize already added the column.
 */
export class AddTemplateButtons1792100000000 implements MigrationInterface {
  name = 'AddTemplateButtons1792100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('templates'))) return;
    if (!(await queryRunner.hasColumn('templates', 'buttons'))) {
      // simple-json: TEXT on both dialects (see jsonColumnType()).
      await queryRunner.query(`ALTER TABLE "templates" ADD COLUMN "buttons" text`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('templates'))) return;
    // A buttons template cannot render without its buttons, so it is removed rather than left behind
    // as a text template that silently sends only its body.
    await queryRunner.query(`DELETE FROM "templates" WHERE "type" = 'buttons'`);
    if (await queryRunner.hasColumn('templates', 'buttons')) {
      await queryRunner.query(`ALTER TABLE "templates" DROP COLUMN "buttons"`);
    }
  }
}

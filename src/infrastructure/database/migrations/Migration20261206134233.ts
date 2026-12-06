import { Migration } from '@mikro-orm/migrations';

export class Migration20261206134233 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table "verification" alter column "value" type text using ("value"::text);`);
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table "verification" alter column "value" type varchar(255) using ("value"::varchar(255));`,
    );
  }
}

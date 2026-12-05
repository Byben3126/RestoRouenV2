import { Migration } from '@mikro-orm/migrations';

export class Migration20261205204618 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table "two_factor" ("id" varchar(255) not null, "secret" text not null, "backup_codes" text not null, "verified" boolean not null default true, "failed_verification_count" int not null default 0, "locked_until" timestamptz null, "user_id" varchar(255) not null, constraint "two_factor_pkey" primary key ("id"));`,
    );
    this.addSql(`create index "two_factor_user_id_index" on "two_factor" ("user_id");`);

    this.addSql(
      `alter table "two_factor" add constraint "two_factor_user_id_foreign" foreign key ("user_id") references "user" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `alter table "user" add column "two_factor_enabled" boolean not null default false;`,
    );

    this.addSql(`alter table "session" add column "two_factor_verified_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "two_factor" cascade;`);

    this.addSql(`alter table "session" drop column "two_factor_verified_at";`);

    this.addSql(`alter table "user" drop column "two_factor_enabled";`);
  }
}

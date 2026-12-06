import { Migration } from '@mikro-orm/migrations';

export class Migration20261206201309 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table "restaurant_medias" ("id" serial primary key, "restaurant_id" uuid not null, "media_id" uuid not null);`,
    );

    this.addSql(
      `alter table "restaurant_medias" add constraint "restaurant_medias_restaurant_id_foreign" foreign key ("restaurant_id") references "restaurant" ("id") on update cascade on delete cascade;`,
    );
    this.addSql(
      `alter table "restaurant_medias" add constraint "restaurant_medias_media_id_foreign" foreign key ("media_id") references "media" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `insert into "restaurant_medias" ("restaurant_id", "media_id")
      select r."id", m."id"
      from "restaurant" r
      cross join lateral jsonb_array_elements_text(coalesce(r."media_ids", '[]'::jsonb)) with ordinality as e(media_id, position)
      join "media" m on m."id"::text = e.media_id
      order by r."id", e.position;`,
    );

    this.addSql(`alter table "restaurant" drop column "media_ids";`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "restaurant" add column "media_ids" jsonb null;`);

    this.addSql(
      `update "restaurant" r set "media_ids" = coalesce(
        (select jsonb_agg(rm."media_id" order by rm."id") from "restaurant_medias" rm where rm."restaurant_id" = r."id"),
        '[]'::jsonb
      );`,
    );

    this.addSql(`drop table if exists "restaurant_medias" cascade;`);
  }
}

import { Migration } from '@mikro-orm/migrations';

export class Migration20261205204609 extends Migration {
  override async up(): Promise<void> {
    const [{ exists }] = (await this.execute(
      `select to_regclass('public.user') is not null as exists`,
    )) as { exists: boolean }[];
    if (exists) return;

    this.addSql(
      `create table "media" ("id" uuid not null, "key" varchar(255) not null, "owner_id" varchar(255) not null, "mime_type" varchar(255) null, "size" bigint null, "status" text check ("status" in ('pending', 'confirmed')) not null default 'pending', "created_at" timestamptz not null, constraint "media_pkey" primary key ("id"));`,
    );

    this.addSql(
      `create table "user" ("id" varchar(255) not null, "name" varchar(255) not null, "email" varchar(255) not null, "email_verified" boolean not null default false, "image" varchar(255) null, "role" varchar(255) null, "banned" boolean null, "ban_reason" varchar(255) null, "ban_expires" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "user_pkey" primary key ("id"));`,
    );
    this.addSql(`alter table "user" add constraint "user_email_unique" unique ("email");`);

    this.addSql(
      `create table "session" ("id" varchar(255) not null, "expires_at" timestamptz not null, "token" varchar(255) not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, "ip_address" varchar(255) null, "user_agent" varchar(255) null, "impersonated_by" varchar(255) null, "user_id" varchar(255) not null, constraint "session_pkey" primary key ("id"));`,
    );
    this.addSql(`alter table "session" add constraint "session_token_unique" unique ("token");`);
    this.addSql(`create index "session_user_id_index" on "session" ("user_id");`);

    this.addSql(
      `create table "app_user" ("id" varchar(255) not null, "language" text check ("language" in ('fr', 'en', 'es')) not null default 'fr', "link_code" varchar(255) not null, "is_active" boolean not null default true, "stripe_customer_id" varchar(255) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "app_user_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "app_user" add constraint "app_user_link_code_unique" unique ("link_code");`,
    );
    this.addSql(
      `alter table "app_user" add constraint "app_user_stripe_customer_id_unique" unique ("stripe_customer_id");`,
    );

    this.addSql(
      `create table "restaurant" ("id" uuid not null, "user_id" varchar(255) not null, "name" varchar(255) not null, "media_ids" jsonb null, "average_rating" double precision not null default 0, "review_count" int not null default 0, "is_active" boolean not null default true, "cloudwaitress_id" varchar(255) null, "cloudwaitress_url" varchar(255) null, "cloudwaitress_webhook_auth_secret" varchar(255) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "restaurant_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "restaurant" add constraint "restaurant_user_id_unique" unique ("user_id");`,
    );
    this.addSql(
      `alter table "restaurant" add constraint "restaurant_cloudwaitress_id_unique" unique ("cloudwaitress_id");`,
    );

    this.addSql(
      `create table "subscription" ("id" uuid not null, "restaurant_id" uuid not null, "stripe_subscription_id" varchar(255) null, "plan" text check ("plan" in ('starter', 'growth', 'pro')) not null, "status" text check ("status" in ('active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'incomplete_expired', 'canceled', 'paused')) not null default 'incomplete', "cancel_at_period_end" boolean not null default false, "current_period_end" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "subscription_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "subscription" add constraint "subscription_stripe_subscription_id_unique" unique ("stripe_subscription_id");`,
    );

    this.addSql(
      `create table "reward" ("id" uuid not null, "restaurant_id" uuid not null, "name" varchar(255) not null, "point_required" int not null, "description" varchar(255) null, "status" text check ("status" in ('active', 'draft', 'archived')) not null default 'active', "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "reward_pkey" primary key ("id"));`,
    );

    this.addSql(
      `create table "reward_medias" ("reward_id" uuid not null, "media_id" uuid not null, constraint "reward_medias_pkey" primary key ("reward_id", "media_id"));`,
    );

    this.addSql(
      `create table "promotion" ("id" uuid not null, "restaurant_id" uuid not null, "name" varchar(255) not null, "audience" text check ("audience" in ('all', 'inactive', 'targeted')) not null default 'all', "internal_status" text check ("internal_status" in ('active', 'draft', 'archived')) not null default 'active', "scheduled_at" timestamptz null, "expires_at" timestamptz null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "promotion_pkey" primary key ("id"));`,
    );

    this.addSql(
      `create table "outlet" ("id" uuid not null, "restaurant_id" uuid not null, "name" varchar(255) not null, "latitude" double precision null, "longitude" double precision null, "formatted_address" varchar(255) null, "place_id" varchar(255) null, "google_my_business_link" varchar(255) null, "is_active" boolean not null default true, "hubrise_access_token" varchar(255) null, "hubrise_location_id" varchar(255) null, "tablet_token_hash" varchar(255) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "outlet_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "outlet" add constraint "outlet_tablet_token_hash_unique" unique ("tablet_token_hash");`,
    );

    this.addSql(
      `create table "person" ("user_id" varchar(255) not null, "first_name" varchar(255) not null, "last_name" varchar(255) null, "date_of_birth" date null, "gender" text check ("gender" in ('male', 'female', 'other')) null, "city" varchar(255) null, "country" varchar(255) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "person_pkey" primary key ("user_id"));`,
    );

    this.addSql(
      `create table "hubrise_order" ("id" uuid not null, "hubrise_order_id" varchar(255) not null, "ref" varchar(255) null, "restaurant_id" uuid not null, "outlet_id" uuid null, "status" varchar(255) not null, "total" int not null, "currency" varchar(255) not null, "points" int not null, "user_id" varchar(255) null, "claimed_at" timestamptz null, "ordered_at" timestamptz not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "hubrise_order_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "hubrise_order" add constraint "hubrise_order_hubrise_order_id_unique" unique ("hubrise_order_id");`,
    );

    this.addSql(
      `create table "pending_points" ("id" uuid not null, "email" varchar(255) not null, "order_id" uuid not null, "created_at" timestamptz not null, constraint "pending_points_pkey" primary key ("id"));`,
    );
    this.addSql(`create index "pending_points_email_index" on "pending_points" ("email");`);
    this.addSql(
      `alter table "pending_points" add constraint "pending_points_order_id_unique" unique ("order_id");`,
    );

    this.addSql(
      `create table "notification_preferences" ("user_id" varchar(255) not null, "points" boolean not null default true, "rewards" boolean not null default true, "promotions" boolean not null default true, "ratings" boolean not null default true, "updated_at" timestamptz not null, constraint "notification_preferences_pkey" primary key ("user_id"));`,
    );

    this.addSql(
      `create table "notification" ("id" uuid not null, "user_id" varchar(255) not null, "restaurant_id" uuid null, "headings" jsonb not null, "contents" jsonb not null, "data" jsonb null, "read_at" timestamptz null, "created_at" timestamptz not null, constraint "notification_pkey" primary key ("id"));`,
    );
    this.addSql(
      `create index "notification_user_id_created_at_index" on "notification" ("user_id", "created_at");`,
    );

    this.addSql(
      `create table "customer" ("id" uuid not null, "user_id" varchar(255) not null, "restaurant_id" uuid not null, "points" int not null default 0, "total_points_gained" int not null default 0, "can_submit_rating" boolean not null default false, "last_visit_date" date null, "notifications_enabled" boolean not null default true, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "customer_pkey" primary key ("id"));`,
    );
    this.addSql(
      `create index "customer_user_id_restaurant_id_index" on "customer" ("user_id", "restaurant_id");`,
    );

    this.addSql(
      `create table "reward_used" ("id" uuid not null, "customer_id" uuid not null, "reward_id" uuid not null, "token_id" uuid null, "used_at" timestamptz null, constraint "reward_used_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "reward_used" add constraint "reward_used_token_id_unique" unique ("token_id");`,
    );

    this.addSql(
      `create table "rating" ("id" uuid not null, "customer_id" uuid not null, "global_rating" smallint not null, "created_at" timestamptz not null, constraint "rating_pkey" primary key ("id"));`,
    );

    this.addSql(
      `create table "promotion_used" ("id" uuid not null, "customer_id" uuid not null, "promotion_id" uuid not null, "used_at" timestamptz null, constraint "promotion_used_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "promotion_used" add constraint "promotion_used_customer_id_promotion_id_unique" unique ("customer_id", "promotion_id");`,
    );

    this.addSql(
      `create table "promotion_target" ("id" uuid not null, "customer_id" uuid not null, "promotion_id" uuid not null, constraint "promotion_target_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "promotion_target" add constraint "promotion_target_customer_id_promotion_id_unique" unique ("customer_id", "promotion_id");`,
    );

    this.addSql(
      `create table "points_transaction" ("id" uuid not null, "customer_id" uuid not null, "amount" int not null, "type" text check ("type" in ('gain', 'loss')) not null, "reason" varchar(255) null, "reactivated_customer" boolean not null, "created_at" timestamptz not null, constraint "points_transaction_pkey" primary key ("id"));`,
    );

    this.addSql(
      `create table "account" ("id" varchar(255) not null, "account_id" varchar(255) not null, "provider_id" varchar(255) not null, "user_id" varchar(255) not null, "access_token" text null, "refresh_token" text null, "id_token" text null, "access_token_expires_at" timestamptz null, "refresh_token_expires_at" timestamptz null, "scope" varchar(255) null, "password" varchar(255) null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "account_pkey" primary key ("id"));`,
    );
    this.addSql(`create index "account_user_id_index" on "account" ("user_id");`);

    this.addSql(
      `create table "verification" ("id" varchar(255) not null, "identifier" varchar(255) not null, "value" varchar(255) not null, "expires_at" timestamptz not null, "created_at" timestamptz not null, "updated_at" timestamptz not null, constraint "verification_pkey" primary key ("id"));`,
    );
    this.addSql(`create index "verification_identifier_index" on "verification" ("identifier");`);

    this.addSql(
      `create table "worker" ("id" uuid not null, "user_id" varchar(255) not null, "email" varchar(255) not null, "first_name" varchar(255) null, "last_name" varchar(255) null, "is_active" boolean not null default true, constraint "worker_pkey" primary key ("id"));`,
    );
    this.addSql(`alter table "worker" add constraint "worker_user_id_unique" unique ("user_id");`);

    this.addSql(
      `alter table "session" add constraint "session_user_id_foreign" foreign key ("user_id") references "user" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `alter table "app_user" add constraint "app_user_id_foreign" foreign key ("id") references "user" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `alter table "restaurant" add constraint "restaurant_user_id_foreign" foreign key ("user_id") references "app_user" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "subscription" add constraint "subscription_restaurant_id_foreign" foreign key ("restaurant_id") references "restaurant" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "reward" add constraint "reward_restaurant_id_foreign" foreign key ("restaurant_id") references "restaurant" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "reward_medias" add constraint "reward_medias_reward_id_foreign" foreign key ("reward_id") references "reward" ("id") on update cascade on delete cascade;`,
    );
    this.addSql(
      `alter table "reward_medias" add constraint "reward_medias_media_id_foreign" foreign key ("media_id") references "media" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `alter table "promotion" add constraint "promotion_restaurant_id_foreign" foreign key ("restaurant_id") references "restaurant" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "outlet" add constraint "outlet_restaurant_id_foreign" foreign key ("restaurant_id") references "restaurant" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "person" add constraint "person_user_id_foreign" foreign key ("user_id") references "app_user" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `alter table "hubrise_order" add constraint "hubrise_order_restaurant_id_foreign" foreign key ("restaurant_id") references "restaurant" ("id") on update cascade;`,
    );
    this.addSql(
      `alter table "hubrise_order" add constraint "hubrise_order_outlet_id_foreign" foreign key ("outlet_id") references "outlet" ("id") on update cascade on delete set null;`,
    );
    this.addSql(
      `alter table "hubrise_order" add constraint "hubrise_order_user_id_foreign" foreign key ("user_id") references "app_user" ("id") on update cascade on delete set null;`,
    );

    this.addSql(
      `alter table "pending_points" add constraint "pending_points_order_id_foreign" foreign key ("order_id") references "hubrise_order" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `alter table "notification_preferences" add constraint "notification_preferences_user_id_foreign" foreign key ("user_id") references "app_user" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `alter table "notification" add constraint "notification_user_id_foreign" foreign key ("user_id") references "app_user" ("id") on update cascade on delete cascade;`,
    );
    this.addSql(
      `alter table "notification" add constraint "notification_restaurant_id_foreign" foreign key ("restaurant_id") references "restaurant" ("id") on update cascade on delete cascade;`,
    );

    this.addSql(
      `alter table "customer" add constraint "customer_user_id_foreign" foreign key ("user_id") references "app_user" ("id") on update cascade;`,
    );
    this.addSql(
      `alter table "customer" add constraint "customer_restaurant_id_foreign" foreign key ("restaurant_id") references "restaurant" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "reward_used" add constraint "reward_used_customer_id_foreign" foreign key ("customer_id") references "customer" ("id") on update cascade;`,
    );
    this.addSql(
      `alter table "reward_used" add constraint "reward_used_reward_id_foreign" foreign key ("reward_id") references "reward" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "rating" add constraint "rating_customer_id_foreign" foreign key ("customer_id") references "customer" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "promotion_used" add constraint "promotion_used_customer_id_foreign" foreign key ("customer_id") references "customer" ("id") on update cascade;`,
    );
    this.addSql(
      `alter table "promotion_used" add constraint "promotion_used_promotion_id_foreign" foreign key ("promotion_id") references "promotion" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "promotion_target" add constraint "promotion_target_customer_id_foreign" foreign key ("customer_id") references "customer" ("id") on update cascade;`,
    );
    this.addSql(
      `alter table "promotion_target" add constraint "promotion_target_promotion_id_foreign" foreign key ("promotion_id") references "promotion" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "points_transaction" add constraint "points_transaction_customer_id_foreign" foreign key ("customer_id") references "customer" ("id") on update cascade;`,
    );

    this.addSql(
      `alter table "account" add constraint "account_user_id_foreign" foreign key ("user_id") references "user" ("id") on update cascade on delete cascade;`,
    );
  }
}

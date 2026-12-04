/**
 * Migration des données de l'API V1 (FastAPI, ids entiers) vers une base V2 vide.
 *
 *   V1_DATABASE_URL=postgres://… DATABASE_URL=postgres://… npx ts-node scripts/migrate-v1.ts --check
 *   V1_DATABASE_URL=postgres://… DATABASE_URL=postgres://… npx ts-node scripts/migrate-v1.ts --run
 *
 * --check : lit la V1, affiche ce qui serait migré, les lignes écartées et les anomalies. N'écrit rien.
 * --run   : même lecture, puis écrit tout dans la V2 en une seule transaction.
 *           Refusé si la base V2 n'est pas vide ou s'il reste des erreurs bloquantes.
 *
 * Ids V2 : UUID v5 de « table V1:id » (users:42) ; le même id V1 donne toujours le même UUID.
 * Mots de passe : le hash bcrypt de la V1 est gardé, Better Auth le vérifie (voir auth.ts).
 * Non migrés : abonnements, ids clients Stripe, notifications, images, sessions et codes
 * (les utilisateurs se reconnectent).
 */
import { createHash, randomBytes } from 'crypto';
import { Client, types } from 'pg';

// Les dates sans fuseau de la V1 (customerpromotion) sont lues en UTC
process.env.TZ = 'UTC';
// Colonnes date (date de naissance) : gardées en texte YYYY-MM-DD, sans passer par un fuseau
types.setTypeParser(1082, (value: string) => value);

const INACTIVE_THRESHOLD_DAYS = Number(process.env.INACTIVE_THRESHOLD_DAYS ?? 30);
const DAY_MS = 24 * 60 * 60 * 1000;

// ── Ids ───────────────────────────────────────────────────────────────────────

/** Espace de noms des UUID v5 de la migration : ne jamais le changer après un premier --run */
const NAMESPACE = Buffer.from('3c1f6b52a8e44d0e9b7a51c2f0d8e6a4', 'hex');

function uuidV5(name: string): string {
  const hash = createHash('sha1').update(NAMESPACE).update(name).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const v2Id = (v1Table: string, v1Id: number) => uuidV5(`${v1Table}:${v1Id}`);

// ── Lignes V1 ─────────────────────────────────────────────────────────────────

interface V1User {
  id: number;
  is_active: boolean | null;
  is_verified: boolean | null;
  link_code: string | null;
  role: string | null;
  language: string | null;
  picture: string | null;
  created_at: Date;
  updated_at: Date;
  identity_id: number | null;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  date_of_birth: string | null;
  gender: string | null;
  country: string | null;
  city: string | null;
  hashed_password: string | null;
  identity_created_at: Date | null;
  identity_updated_at: Date | null;
}

interface V1Restaurant {
  id: number;
  user_id: number | null;
  name: string;
  latitude: number | null;
  longitude: number | null;
  formattedAddress: string | null;
  googleMyBuisnessLink: string | null;
  placeId: string | null;
  images: string | null;
  cloudwaitress_id: string | null;
  cloudwaitress_url: string | null;
  cloudwaitress_webhook_auth_secret: string | null;
  average_rating: number | null;
  review_count: number | null;
  created_at: Date;
  updated_at: Date;
}

interface V1Reward {
  id: number;
  restaurant_id: number | null;
  name: string;
  point_required: number;
  created_at: Date;
  updated_at: Date;
}

interface V1Customer {
  id: number;
  restaurant_id: number | null;
  user_id: number | null;
  points: number | null;
  total_points_gained: number | null;
  can_submit_rating: boolean | null;
  last_visit_date: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface V1PointHistory {
  id: number;
  restaurant_id: number | null;
  user_id: number | null;
  points: number;
  action: string;
  created_at: Date;
}

interface V1Promotion {
  id: number;
  restaurant_id: number | null;
  name: string;
  forEveryone: boolean;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface V1CustomerPromotion {
  id: number;
  promotion_id: number | null;
  customer_id: number | null;
  used: boolean;
  updated_at: Date;
}

// ── Correspondances ───────────────────────────────────────────────────────────

// SQLAlchemy enregistre le nom des enums Python (french, male) ; les valeurs (fr, m) sont aussi acceptées
const LANGUAGES: Record<string, string> = {
  french: 'fr',
  fr: 'fr',
  english: 'en',
  en: 'en',
  spanish: 'es',
  es: 'es',
};
const GENDERS: Record<string, string> = {
  male: 'male',
  m: 'male',
  female: 'female',
  f: 'female',
  other: 'other',
  o: 'other',
};
const POINT_ACTIONS = ['gain', 'loss'];

// ── Rapport ───────────────────────────────────────────────────────────────────

type V2Row = Record<string, unknown>;

class Report {
  /** Lignes V1 non migrées, par raison */
  readonly skipped = new Map<string, string[]>();
  /** Migrées, mais à vérifier */
  readonly warnings = new Map<string, string[]>();
  /** Empêchent le --run */
  readonly errors = new Map<string, string[]>();

  skip(reason: string, row: string) {
    this.add(this.skipped, reason, row);
  }
  warn(reason: string, row: string) {
    this.add(this.warnings, reason, row);
  }
  error(reason: string, row: string) {
    this.add(this.errors, reason, row);
  }

  print(rows: Record<string, V2Row[]>) {
    console.log('\n── Lignes à écrire dans la V2 ──');
    for (const [table, list] of Object.entries(rows))
      console.log(`  ${table.padEnd(20)} ${list.length}`);
    this.printGroup('Lignes V1 écartées', this.skipped);
    this.printGroup('Anomalies (migrées quand même)', this.warnings);
    this.printGroup('ERREURS BLOQUANTES', this.errors);
  }

  private add(group: Map<string, string[]>, reason: string, row: string) {
    group.set(reason, [...(group.get(reason) ?? []), row]);
  }

  private printGroup(title: string, group: Map<string, string[]>) {
    if (!group.size) return;
    console.log(`\n── ${title} ──`);
    for (const [reason, list] of group) {
      const sample = list.slice(0, 20).join(', ');
      console.log(`  ${reason} (${list.length}) : ${sample}${list.length > 20 ? ', …' : ''}`);
    }
  }
}

// ── Transformation ────────────────────────────────────────────────────────────

async function readV1(v1: Client) {
  const query = async <T>(sql: string) => (await v1.query<T & V2Row>(sql)).rows;
  return {
    users: await query<V1User>(`
      select u.*, i.id as identity_id, i.email, i.first_name, i.last_name, i.date_of_birth,
        i.gender, i.country, i.city, i.hashed_password,
        i.created_at as identity_created_at, i.updated_at as identity_updated_at
      from users u left join identity i on i.user_id = u.id
      order by u.id`),
    orphanIdentities: await query<{ id: number; email: string }>(
      `select id, email from identity where user_id is null or user_id not in (select id from users)`,
    ),
    restaurants: await query<V1Restaurant>(`select * from restaurant order by id`),
    rewards: await query<V1Reward>(`select * from reward order by id`),
    customers: await query<V1Customer>(`select * from customer order by id`),
    pointHistory: await query<V1PointHistory>(`select * from pointhistory order by created_at, id`),
    promotions: await query<V1Promotion>(`select * from promotion order by id`),
    customerPromotions: await query<V1CustomerPromotion>(
      `select * from customerpromotion order by id`,
    ),
  };
}

function transform(v1: Awaited<ReturnType<typeof readV1>>, report: Report) {
  const rows: Record<string, V2Row[]> = {
    user: [],
    account: [],
    app_user: [],
    person: [],
    restaurant: [],
    outlet: [],
    reward: [],
    customer: [],
    points_transaction: [],
    promotion: [],
    promotion_target: [],
    promotion_used: [],
  };

  // ── Utilisateurs : users + identity → user, account, app_user, person
  for (const identity of v1.orphanIdentities) {
    report.skip('identity sans user', `identity ${identity.id} (${identity.email})`);
  }

  const emails = new Map<string, number[]>();
  for (const u of v1.users) {
    if (!u.email) continue;
    const email = u.email.trim().toLowerCase();
    emails.set(email, [...(emails.get(email) ?? []), u.id]);
  }
  for (const [email, ids] of emails) {
    if (ids.length > 1) {
      report.error(
        'email en double (Better Auth ignore la casse)',
        `${email} : users ${ids.join(', ')}`,
      );
    }
  }

  const userIds = new Map<number, string>();
  for (const u of v1.users) {
    if (!u.email || !u.identity_id) {
      report.skip('user sans identity (ni email ni mot de passe)', `users ${u.id}`);
      continue;
    }
    const id = v2Id('users', u.id);
    userIds.set(u.id, id);

    const email = u.email.trim().toLowerCase();
    const firstName = u.first_name?.trim() ?? '';
    const lastName = u.last_name?.trim() || null;
    const language = LANGUAGES[u.language ?? 'french'];
    if (!language) report.warn('langue inconnue, mise à fr', `users ${u.id} (${u.language})`);
    const gender = u.gender ? GENDERS[u.gender] : null;
    if (u.gender && !gender)
      report.warn('genre inconnu, laissé vide', `users ${u.id} (${u.gender})`);
    if (!u.hashed_password?.startsWith('$2')) {
      report.warn('mot de passe non bcrypt : devra être réinitialisé', `users ${u.id}`);
    }
    if (u.picture && !/^https?:\/\//.test(u.picture)) {
      report.warn('photo de profil locale non migrée', `users ${u.id}`);
    }

    rows.user.push({
      id,
      name: [firstName, lastName].filter(Boolean).join(' ') || email,
      email,
      email_verified: u.is_verified ?? false,
      image: u.picture && /^https?:\/\//.test(u.picture) ? u.picture : null,
      role: u.role === 'admin' ? 'admin' : 'user',
      created_at: u.created_at,
      updated_at: u.updated_at,
    });
    // Compte email + mot de passe de Better Auth : accountId = id du user
    rows.account.push({
      id: v2Id('identity', u.identity_id),
      account_id: id,
      provider_id: 'credential',
      user_id: id,
      password: u.hashed_password,
      created_at: u.identity_created_at ?? u.created_at,
      updated_at: u.identity_updated_at ?? u.updated_at,
    });
    rows.app_user.push({
      id,
      language: language ?? 'fr',
      link_code: u.link_code ?? randomBytes(4).toString('hex').toUpperCase(),
      is_active: u.is_active ?? true,
      created_at: u.created_at,
      updated_at: u.updated_at,
    });
    rows.person.push({
      user_id: id,
      first_name: firstName,
      last_name: lastName,
      date_of_birth: u.date_of_birth,
      gender,
      city: u.city,
      country: u.country,
      created_at: u.identity_created_at ?? u.created_at,
      updated_at: u.identity_updated_at ?? u.updated_at,
    });
  }

  // ── Restaurants : la localisation V1 devient l'établissement principal
  const restaurantIds = new Map<number, string>();
  for (const r of v1.restaurants) {
    const userId = r.user_id !== null ? userIds.get(r.user_id) : undefined;
    if (!userId) {
      report.skip('restaurant sans propriétaire migré', `restaurant ${r.id} (${r.name})`);
      continue;
    }
    const id = v2Id('restaurant', r.id);
    restaurantIds.set(r.id, id);

    const images = parseImages(r.images);
    if (images.length)
      report.warn('images à re-téléverser', `restaurant ${r.id} (${images.length})`);

    rows.restaurant.push({
      id,
      user_id: userId,
      name: r.name,
      media_ids: '[]',
      average_rating: r.average_rating ?? 0,
      review_count: r.review_count ?? 0,
      is_active: true,
      cloudwaitress_id: r.cloudwaitress_id,
      cloudwaitress_url: r.cloudwaitress_url,
      cloudwaitress_webhook_auth_secret: r.cloudwaitress_webhook_auth_secret,
      created_at: r.created_at,
      updated_at: r.updated_at,
    });
    rows.outlet.push({
      id: v2Id('outlet', r.id),
      restaurant_id: id,
      name: r.name,
      latitude: r.latitude,
      longitude: r.longitude,
      formatted_address: r.formattedAddress,
      place_id: r.placeId,
      google_my_business_link: r.googleMyBuisnessLink,
      is_active: true,
      created_at: r.created_at,
      updated_at: r.updated_at,
    });
  }

  for (const r of v1.rewards) {
    const restaurantId = r.restaurant_id !== null ? restaurantIds.get(r.restaurant_id) : undefined;
    if (!restaurantId) {
      report.skip('récompense sans restaurant migré', `reward ${r.id}`);
      continue;
    }
    rows.reward.push({
      id: v2Id('reward', r.id),
      restaurant_id: restaurantId,
      name: r.name,
      point_required: r.point_required,
      status: 'active',
      created_at: r.created_at,
      updated_at: r.updated_at,
    });
  }

  // ── Historique de points, groupé par carte (restaurant, user) comme en V1
  const historyByCard = new Map<string, V1PointHistory[]>();
  for (const h of v1.pointHistory) {
    const key = `${h.restaurant_id}:${h.user_id}`;
    historyByCard.set(key, [...(historyByCard.get(key) ?? []), h]);
  }

  // ── Cartes de fidélité
  const customerIds = new Map<number, string>();
  const customerIdsByCard = new Map<string, string>();
  for (const c of v1.customers) {
    const userId = c.user_id !== null ? userIds.get(c.user_id) : undefined;
    const restaurantId = c.restaurant_id !== null ? restaurantIds.get(c.restaurant_id) : undefined;
    if (!userId || !restaurantId) {
      report.skip('carte sans user ou restaurant migré', `customer ${c.id}`);
      continue;
    }
    const id = v2Id('customer', c.id);
    customerIds.set(c.id, id);
    const key = `${c.restaurant_id}:${c.user_id}`;
    customerIdsByCard.set(key, id);

    const history = historyByCard.get(key) ?? [];
    const gained = history.filter((h) => h.action === 'gain').reduce((s, h) => s + h.points, 0);
    const balance = history.reduce((s, h) => s + (h.action === 'gain' ? h.points : -h.points), 0);
    const points = c.points ?? 0;
    if (points < 0) report.warn('solde négatif', `customer ${c.id} (${points})`);
    if (history.length && balance !== points) {
      report.warn(
        'solde différent de l’historique (solde gardé)',
        `customer ${c.id} (${points} ≠ ${balance})`,
      );
    }

    rows.customer.push({
      id,
      user_id: userId,
      restaurant_id: restaurantId,
      points,
      total_points_gained: c.total_points_gained ?? gained,
      can_submit_rating: c.can_submit_rating ?? false,
      last_visit_date: c.last_visit_date ? c.last_visit_date.toISOString().slice(0, 10) : null,
      notifications_enabled: true,
      created_at: c.created_at,
      updated_at: c.updated_at,
    });
  }

  for (const [key, history] of historyByCard) {
    const customerId = customerIdsByCard.get(key);
    let previous: Date | null = null;
    for (const h of history) {
      if (!customerId) {
        report.skip('historique sans carte migrée', `pointhistory ${h.id}`);
        continue;
      }
      if (!POINT_ACTIONS.includes(h.action)) {
        report.skip('action inconnue', `pointhistory ${h.id} (${h.action})`);
        continue;
      }
      if (h.points < 0) report.warn('montant négatif', `pointhistory ${h.id} (${h.points})`);
      // Même règle que Customer.isInactive en V2 : jamais venu, ou plus de N jours sans visite
      const inactive =
        !previous || h.created_at.getTime() - previous.getTime() > INACTIVE_THRESHOLD_DAYS * DAY_MS;
      rows.points_transaction.push({
        id: v2Id('pointhistory', h.id),
        customer_id: customerId,
        amount: h.points,
        type: h.action,
        reason: null,
        reactivated_customer: inactive,
        created_at: h.created_at,
      });
      previous = h.created_at;
    }
  }

  // ── Promotions : forEveryone → all, sinon ciblée (la V1 ne distingue pas les clients inactifs)
  const promotions = new Map<number, { id: string; forEveryone: boolean }>();
  for (const p of v1.promotions) {
    const restaurantId = p.restaurant_id !== null ? restaurantIds.get(p.restaurant_id) : undefined;
    if (!restaurantId) {
      report.skip('promotion sans restaurant migré', `promotion ${p.id}`);
      continue;
    }
    const id = v2Id('promotion', p.id);
    promotions.set(p.id, { id, forEveryone: p.forEveryone });
    rows.promotion.push({
      id,
      restaurant_id: restaurantId,
      name: p.name,
      audience: p.forEveryone ? 'all' : 'targeted',
      internal_status: 'active',
      expires_at: p.expires_at,
      created_at: p.created_at,
      updated_at: p.updated_at,
    });
  }

  // Une seule cible et une seule utilisation par (client, promotion) en V2
  const targets = new Set<string>();
  const usages = new Set<string>();
  for (const cp of v1.customerPromotions) {
    const promotion = cp.promotion_id !== null ? promotions.get(cp.promotion_id) : undefined;
    const customerId = cp.customer_id !== null ? customerIds.get(cp.customer_id) : undefined;
    if (!promotion || !customerId) {
      report.skip('promotion client sans promotion ou carte migrée', `customerpromotion ${cp.id}`);
      continue;
    }
    const key = `${customerId}:${promotion.id}`;
    if (!promotion.forEveryone && !targets.has(key)) {
      targets.add(key);
      rows.promotion_target.push({
        id: v2Id('customerpromotion-target', cp.id),
        customer_id: customerId,
        promotion_id: promotion.id,
      });
    }
    if (cp.used && !usages.has(key)) {
      usages.add(key);
      rows.promotion_used.push({
        id: v2Id('customerpromotion', cp.id),
        customer_id: customerId,
        promotion_id: promotion.id,
        used_at: cp.updated_at,
      });
    }
  }

  return rows;
}

function parseImages(images: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(images ?? '[]');
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

// ── Écriture ──────────────────────────────────────────────────────────────────

/** Insertions par lots : Postgres accepte au plus 65 535 paramètres par requête */
async function insertRows(v2: Client, table: string, rows: V2Row[]) {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]);
  const batchSize = Math.floor(60_000 / columns.length);
  for (let start = 0; start < rows.length; start += batchSize) {
    const batch = rows.slice(start, start + batchSize);
    const values = batch.map(
      (_, r) => `(${columns.map((_, c) => `$${r * columns.length + c + 1}`).join(', ')})`,
    );
    await v2.query(
      `insert into "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) values ${values.join(', ')}`,
      batch.flatMap((row) => columns.map((c) => row[c])),
    );
  }
}

async function run(rows: Record<string, V2Row[]>) {
  const v2 = new Client({ connectionString: requireEnv('DATABASE_URL') });
  await v2.connect();
  try {
    const { rows: existing } = await v2.query<{ count: number }>(
      `select (select count(*) from "user") + (select count(*) from restaurant) as count`,
    );
    if (Number(existing[0].count) > 0)
      throw new Error('La base V2 n’est pas vide : migration annulée');

    await v2.query('begin');
    // Dans l'ordre des clés étrangères
    for (const [table, list] of Object.entries(rows)) {
      await insertRows(v2, table, list);
      console.log(`  ${table.padEnd(20)} ${list.length} ✓`);
    }
    await v2.query('commit');
    console.log('\nMigration terminée.');
  } catch (error) {
    await v2.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    await v2.end();
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable ${name} manquante`);
  return value;
}

async function main() {
  const mode = process.argv[2];
  if (mode !== '--check' && mode !== '--run') {
    throw new Error('Usage : migrate-v1.ts --check | --run');
  }

  const v1 = new Client({ connectionString: requireEnv('V1_DATABASE_URL') });
  await v1.connect();
  const data = await readV1(v1).finally(() => v1.end());

  const report = new Report();
  const rows = transform(data, report);
  report.print(rows);

  if (mode === '--check') return;
  if (report.errors.size)
    throw new Error('Erreurs bloquantes : corrigez-les dans la V1 puis relancez');
  console.log('\n── Écriture dans la V2 ──');
  await run(rows);
}

main().catch((error: unknown) => {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});

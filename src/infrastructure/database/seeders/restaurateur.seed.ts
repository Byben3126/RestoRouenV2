import { EntityManager, QueryOrder, RequiredEntityData } from '@mikro-orm/core';
import { Seeder } from '@mikro-orm/seeder';

import { User } from '../../../modules/auth/entities/user.entity';
import { AccountFactory } from '../../../modules/auth/seeders/account.factory';
import { UserFactory } from '../../../modules/auth/seeders/user.factory';
import { Customer } from '../../../modules/customer/entities/customer.entity';
import { Restaurant } from '../../../modules/restaurant/entities/restaurant.entity';
import {
  Subscription,
  SubscriptionPlan,
  SubscriptionStatus,
} from '../../../modules/subscription/entities/subscription_restaurant.entity';
import { Language } from '../../../modules/user/entities/app-user.entity';
import { AppUserFactory } from '../../../modules/user/seeders/app-user.factory';
import { PersonFactory } from '../../../modules/user/seeders/person.factory';
import { TEST_USER_EMAIL } from './test-user.seed';

export const RESTAURATEUR_EMAIL = 'restaurateur@restorouen.test';

/**
 * Compte restaurateur de test, mot de passe SEED_PASSWORD. Il reprend un restaurant déjà en base,
 * celui de la première carte du client de test, avec un abonnement actif : de quoi ouvrir le
 * dashboard du Saas. Ne fait rien si le compte existe déjà.
 * Seul : npx mikro-orm seeder:run --class=RestaurateurSeeder
 */
export class RestaurateurSeeder extends Seeder {
  async run(em: EntityManager): Promise<void> {
    if (await em.count(User, { email: RESTAURATEUR_EMAIL })) return;

    const user = await new UserFactory(em).createOne({
      name: 'Restaurateur Test',
      email: RESTAURATEUR_EMAIL,
      emailVerified: true,
      role: 'restaurateur',
    });
    await new AccountFactory(em).createOne({ accountId: user.id, user });
    const appUser = await new AppUserFactory(em).createOne({
      authUser: user,
      language: Language.FRENCH,
      isRestaurantOwner: true,
    });
    await new PersonFactory(em).createOne({
      user: appUser,
      firstName: 'Restaurateur',
      lastName: 'Test',
    });

    // Le client de test apparaît ainsi parmi les clients du restaurant
    const card = await em.findOne(
      Customer,
      { user: { authUser: { email: TEST_USER_EMAIL } } },
      { populate: ['restaurant'], orderBy: { restaurant: { name: QueryOrder.ASC } } },
    );
    const restaurant =
      card?.restaurant ??
      (await em.findOneOrFail(
        Restaurant,
        { isActive: true },
        { orderBy: { name: QueryOrder.ASC } },
      ));
    restaurant.user = appUser;

    // Sans abonnement actif, le dashboard du Saas renvoie vers l'onboarding
    const currentPeriodEnd = new Date();
    currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + 1);
    em.create(Subscription, {
      restaurant,
      plan: SubscriptionPlan.PRO,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd,
    } as RequiredEntityData<Subscription>);

    await em.flush();
  }
}

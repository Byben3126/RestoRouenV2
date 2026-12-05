import { Entity, Index, ManyToOne, PrimaryKey, Property } from '@mikro-orm/core';

import { User } from './user.entity';

@Entity({ tableName: 'two_factor' })
export class TwoFactor {
  @PrimaryKey()
  id!: string;

  @Property({ type: 'text' })
  secret!: string;

  @Property({ type: 'text' })
  backupCodes!: string;

  @Property({ default: true })
  verified: boolean = true;

  @Property({ default: 0 })
  failedVerificationCount: number = 0;

  @Property({ nullable: true })
  lockedUntil?: Date;

  @Index()
  @ManyToOne(() => User, { deleteRule: 'cascade' })
  user!: User;
}

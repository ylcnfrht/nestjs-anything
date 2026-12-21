import { Injectable } from '@nestjs/common';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../db/prisma.service';

export interface User {
  id: string;
  username: string;
  email: string;
  password: string;
  bio: string | null;
  image: string | null;
}

export const DEFAULT_IMAGE = 'https://static.productionready.io/images/smiley-cyrus.jpg';

// Passwords are hashed on sign-up only. A password changed through PUT /user is stored as typed, so it never
// matches at login afterwards: the legacy app does the same (its encoder rejects what it did not encode).
export const hashPassword = (pw: string) => {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(pw, salt, 32).toString('hex')}`;
};
export function passwordMatches(pw: string, stored: string) {
  const [kind, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const a = scryptSync(pw, salt, 32);
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

type Field = 'username' | 'email' | 'password' | 'bio' | 'image';

@Injectable()
export class UsersRepository {
  constructor(private readonly db: PrismaService) {}

  async create(email: string, username: string, password: string): Promise<User> {
    return (await this.db.users.create({ data: { id: randomUUID(), username, email, password: hashPassword(password), bio: '', image: DEFAULT_IMAGE } })) as User;
  }
  byId(id: string) {
    return this.db.users.findUnique({ where: { id } }) as Promise<User | null>;
  }
  byIds(ids: string[]) {
    return this.db.users.findMany({ where: { id: { in: ids } } }) as Promise<User[]>;
  }
  byUsername(username: string) {
    return this.db.users.findUnique({ where: { username } }) as Promise<User | null>;
  }
  byEmail(email: string) {
    return this.db.users.findUnique({ where: { email } }) as Promise<User | null>;
  }
  // Only non-empty values change a field.
  async update(id: string, changes: Partial<Record<Field, string | null>>) {
    const fields: Field[] = ['username', 'email', 'password', 'bio', 'image'];
    const data = Object.fromEntries(fields.filter((f) => changes[f] != null && changes[f] !== '').map((f) => [f, changes[f]]));
    await this.db.users.update({ where: { id }, data });
  }

  async isFollowing(userId: string, targetId: string) {
    return !!(await this.db.follows.findUnique({ where: { user_id_follow_id: { user_id: userId, follow_id: targetId } } }));
  }
  async follow(userId: string, targetId: string) {
    if (!(await this.isFollowing(userId, targetId))) await this.db.follows.create({ data: { user_id: userId, follow_id: targetId } });
  }
  async unfollow(userId: string, targetId: string) {
    await this.db.follows.deleteMany({ where: { user_id: userId, follow_id: targetId } });
  }
  async followedIds(userId: string): Promise<string[]> {
    return (await this.db.follows.findMany({ where: { user_id: userId } })).map((r) => r.follow_id);
  }
  async followingAmong(userId: string, ids: string[]): Promise<Set<string>> {
    return new Set((await this.db.follows.findMany({ where: { user_id: userId, follow_id: { in: ids } } })).map((r) => r.follow_id));
  }
}

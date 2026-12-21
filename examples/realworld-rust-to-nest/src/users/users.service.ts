// ported from: src/database/users.rs, src/models/user.rs
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { User } from '../database/entities';
import { IGNORED_USER_FIELDS } from '../common/known-bugs';
import { hashPassword, verifyPassword } from './password';
import type { UpdateUserData } from './dto/users.dto';

export type UserCreation = { user: User } | { taken: 'username' | 'email' };
// UserCreationError: the unique constraint the insert broke; any other database error panics
const TAKEN: Record<string, 'username' | 'email'> = { users_username_key: 'username', users_email_key: 'email' };

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  async create(username: string, email: string, password: string): Promise<UserCreation> {
    const hash = await hashPassword(password);
    try {
      const res = await this.users.createQueryBuilder().insert().values({ username, email, hash }).returning('*').execute();
      return { user: res.raw[0] };
    } catch (err) {
      const taken = err instanceof QueryFailedError ? TAKEN[(err.driverError as { constraint?: string }).constraint ?? ''] : undefined;
      if (taken) return { taken };
      throw err;
    }
  }

  async login(email: string, password: string): Promise<User | null> {
    const user = await this.users.findOneBy({ email });
    return user && (await verifyPassword(password, user.hash)) ? user : null;
  }

  find(id: number): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  // AsChangeset: only the fields that are Some; known-bugs: the password is dropped, and every failure is None
  async update(id: number, data: UpdateUserData): Promise<User | null> {
    const changes = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== undefined && !IGNORED_USER_FIELDS.includes(k)));
    if (!Object.keys(changes).length) return null; // diesel: "There are no changes to save"
    try {
      const res = await this.users.createQueryBuilder().update().set(changes).where('id = :id', { id }).returning('*').execute();
      return res.raw[0] ?? null;
    } catch (err) {
      if (err instanceof QueryFailedError) return null;
      throw err;
    }
  }
}

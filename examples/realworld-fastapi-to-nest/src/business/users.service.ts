// ported from: app/services/authentication.py, app/db/repositories/users.py, app/api/routes/authentication.py, app/api/routes/users.py, app/api/dependencies/authentication.py, app/models/domain/users.py
//   app/db/repositories/users.py, app/api/dependencies/authentication.py (_get_current_user)
import { Injectable } from '@nestjs/common';
import { newOrOld } from '../common/known-bugs';
import type { UserRow } from '../data-access/repositories/rows';
import { UsersRepository } from '../data-access/repositories/users.repository';
import { DomainError } from './errors';
import type { User } from './models';
import { checkPassword, hashPassword } from './password';
import { TokenService } from './token.service';

const toUser = (r: UserRow): User => ({ id: r.id, username: r.username, email: r.email, bio: r.bio, image: r.image, salt: r.salt, hashedPassword: r.hashedPassword });

export interface UserChanges {
  username?: string | null;
  email?: string | null;
  password?: string | null;
  bio?: string | null;
  image?: string | null;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly users: UsersRepository,
    private readonly tokens: TokenService,
  ) {}

  async login(email: string, password: string): Promise<User> {
    const row = await this.users.byEmail(email);
    if (!row || !checkPassword(row.salt, password, row.hashedPassword)) throw new DomainError('incorrect-login');
    return toUser(row);
  }

  async register(username: string, email: string, password: string): Promise<User> {
    if (await this.users.byUsername(username)) throw new DomainError('username-taken');
    if (await this.users.byEmail(email)) throw new DomainError('email-taken');
    const secret = hashPassword(password);
    const created = await this.users.create({ username, email, ...secret });
    return { id: created.id, username, email, bio: '', image: null, ...secret };
  }

  // The user a token names; a bad token and a user that no longer exists are the same error
  async fromToken(token: string): Promise<User> {
    const username = this.tokens.username(token);
    const row = username == null ? undefined : await this.users.byUsername(username);
    if (!row) throw new DomainError('invalid-credentials');
    return toUser(row);
  }

  async update(current: User, c: UserChanges): Promise<User> {
    if (c.username && c.username !== current.username && (await this.users.byUsername(c.username))) throw new DomainError('username-taken');
    if (c.email && c.email !== current.email && (await this.users.byEmail(c.email))) throw new DomainError('email-taken');
    const row = await this.users.byUsername(current.username);
    if (!row) throw new Error(`user ${current.username} does not exist`); // EntityDoesNotExist, uncaught: 500
    const user = toUser(row);
    user.username = newOrOld(c.username, user.username);
    user.email = newOrOld(c.email, user.email);
    user.bio = newOrOld(c.bio, user.bio);
    user.image = newOrOld(c.image, user.image);
    if (c.password) Object.assign(user, hashPassword(c.password));
    await this.users.update(current.username, { username: user.username, email: user.email, salt: user.salt, hashedPassword: user.hashedPassword, bio: user.bio, image: user.image });
    return user;
  }
}

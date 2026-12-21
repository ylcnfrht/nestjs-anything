// ported from: Features/Users/Create.cs, Features/Users/Login.cs, Features/Users/Details.cs, Features/Users/Edit.cs
import { Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import type { Persons } from '@prisma/client';
import { PrismaService } from '../db/prisma.service';
import { JwtService } from '../auth/jwt.service';
import { hashPassword, verifyPassword } from '../auth/password-hasher';
import { notFound, RestException, taken } from '../common/errors';
import { LoginRequest, RegisterRequest, UpdateUserRequest, UserJson } from './users.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly db: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  // Every answer carries a new token.
  private view(p: Persons) {
    return { user: plainToInstance(UserJson, { ...pick(p), token: this.jwt.createToken(p.PersonId) }, { excludeExtraneousValues: true }) };
  }

  async register({ user }: RegisterRequest) {
    if (await this.db.persons.findFirst({ where: { Username: user.username } })) throw taken('username');
    if (await this.db.persons.findFirst({ where: { Email: user.email } })) throw taken('email');
    const person = await this.db.persons.create({ data: { Username: user.username, Email: user.email, Hash: await hashPassword(user.password!), Salt: new Uint8Array(0) } });
    return this.view(person);
  }

  async login({ user }: LoginRequest) {
    const person = await this.db.persons.findFirst({ where: { Email: user.email } });
    if (!person || !(await verifyPassword(user.password!, Buffer.from(person.Hash), Buffer.from(person.Salt)))) throw new RestException(401, 'credentials', 'invalid');
    if (person.Hash.length === 64) await this.db.persons.update({ where: { PersonId: person.PersonId }, data: { Hash: await hashPassword(user.password!), Salt: new Uint8Array(0) } });
    return this.view(person);
  }

  async current(personId: number) {
    const person = await this.db.persons.findUnique({ where: { PersonId: personId } });
    if (!person) throw notFound('user');
    return this.view(person);
  }

  // Only the fields present change; a taken username or email is a 409 (username checked first); an empty bio or
  // image becomes null.
  async update(personId: number, { user }: UpdateUserRequest) {
    const person = await this.db.persons.findUnique({ where: { PersonId: personId } });
    if (!person) throw notFound('user');
    const data: Partial<Persons> = {};
    if ('username' in user && user.username !== person.Username) {
      if (await this.db.persons.findFirst({ where: { Username: user.username } })) throw taken('username');
      data.Username = user.username ?? null;
    }
    if ('email' in user && user.email !== person.Email) {
      if (await this.db.persons.findFirst({ where: { Email: user.email } })) throw taken('email');
      data.Email = user.email ?? null;
    }
    // NEST_VARIANT=wrong keeps an empty bio as "": the deliberate mistake scripts/try-realworld-dotnet.mjs shows the gate refusing
    if ('bio' in user) data.Bio = process.env.NEST_VARIANT === 'wrong' ? (user.bio ?? null) : user.bio || null;
    if ('image' in user) data.Image = user.image || null;
    if ('password' in user && user.password?.trim()) {
      data.Hash = await hashPassword(user.password);
      data.Salt = new Uint8Array(0);
    }
    return this.view(await this.db.persons.update({ where: { PersonId: personId }, data }));
  }
}

const pick = (p: Persons) => ({ username: p.Username, email: p.Email, bio: p.Bio, image: p.Image });

import { Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { InvalidLogin, ValidationFailed } from '../common/errors';
import { JwtService } from '../auth/jwt.service';
import { passwordMatches, User, UsersRepository } from './users.repository';
import { LoginDto, RegisterDto, UpdateUserDto, UserJson } from './users.dto';

export const userJson = (u: User, token: string | undefined) => ({ user: plainToInstance(UserJson, { ...u, token }, { excludeExtraneousValues: true }) });

@Injectable()
export class UsersService {
  constructor(
    private readonly users: UsersRepository,
    private readonly jwt: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    const user = await this.users.create(dto.email, dto.username, dto.password);
    return userJson(user, this.jwt.toToken(user.id));
  }

  async login(dto: LoginDto) {
    const user = await this.users.byEmail(dto.email);
    if (!user || !passwordMatches(dto.password, user.password)) throw new InvalidLogin();
    return userJson(user, this.jwt.toToken(user.id));
  }

  async current(me: User, token: string | undefined) {
    return userJson((await this.users.byId(me.id))!, token);
  }

  // The legacy app checks "taken by someone else" on the service call (@Valid UpdateUserCommand), after the
  // request body passed its own checks: it needs the caller, so it lives here and not on the DTO.
  async update(me: User, dto: UpdateUserDto, token: string | undefined) {
    const taken: [string, string][] = [];
    const byEmail = await this.users.byEmail(dto.email ?? '');
    const byName = await this.users.byUsername(dto.username ?? '');
    if (byEmail && byEmail.id !== me.id) taken.push(['email', 'email already exist']);
    if (byName && byName.id !== me.id) taken.push(['username', 'username already exist']);
    if (taken.length) throw new ValidationFailed(taken);
    await this.users.update(me.id, dto);
    return userJson((await this.users.byId(me.id))!, token);
  }
}

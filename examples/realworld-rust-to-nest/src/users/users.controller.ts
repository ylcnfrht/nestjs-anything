// ported from: src/routes/users.rs
import { Body, Controller, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard, UserId } from '../common/auth/auth.guard';
import { TokenService } from '../common/auth/token.service';
import { JsonBody } from '../common/body/json-body';
import { FieldErrors, NotFound } from '../common/errors/http-error';
import { userAuthJson } from '../database/json';
import type { User } from '../database/entities';
import { LoginUserBody, NewUserBody, UpdateUserBody } from './dto/users.dto';
import { UsersService } from './users.service';

@Controller('api')
export class UsersController {
  constructor(private readonly users: UsersService, private readonly tokens: TokenService) {}

  private answer(user: User | null) {
    if (!user) throw new NotFound();
    return { user: userAuthJson(user, this.tokens.issue(user)) };
  }

  @Post('users')
  @HttpCode(200)
  @JsonBody()
  async register(@Body() body: NewUserBody) {
    const { username, email, password } = body.user as Required<NewUserBody['user']>;
    const res = await this.users.create(username, email, password);
    if ('taken' in res) throw new FieldErrors({ [res.taken]: ['has already been taken'] });
    return this.answer(res.user);
  }

  @Post('users/login')
  @HttpCode(200)
  @JsonBody()
  async login(@Body() body: LoginUserBody) {
    const user = await this.users.login(body.user.email!, body.user.password!);
    if (!user) throw new FieldErrors({ 'email or password': ['is invalid'] });
    return this.answer(user);
  }

  @Get('user')
  @UseGuards(AuthGuard)
  async current(@UserId() id: number) {
    return this.answer(await this.users.find(id));
  }

  @Put('user')
  @UseGuards(AuthGuard)
  @JsonBody()
  async update(@UserId() id: number, @Body() body: UpdateUserBody) {
    return this.answer(await this.users.update(id, body.user));
  }
}

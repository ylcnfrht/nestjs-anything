// ported from: app/api/routes/users.py, app/models/schemas/users.py
import { Controller, Get, Put, UseGuards } from '@nestjs/common';
import { TokenService } from '../../business/token.service';
import type { User } from '../../business/models';
import { UsersService } from '../../business/users.service';
import { UserGuard } from '../auth/guards';
import { CurrentUser, JsonBody } from '../auth/params';
import { UserChangesRequest } from '../dto/users.dto';
import { userBody } from '../presenters';
import { validation } from '../validation/request-validation';

@Controller('api/user')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
  ) {}

  @Get()
  @UseGuards(UserGuard)
  current(@CurrentUser() user: User) {
    return userBody(user, this.tokens.forUser(user.username));
  }

  @Put()
  @UseGuards(UserGuard)
  async update(@CurrentUser() current: User, @JsonBody(validation()) { user }: UserChangesRequest) {
    const updated = await this.users.update(current, user);
    return userBody(updated, this.tokens.forUser(updated.username));
  }
}

// ported from: app/api/routes/authentication.py, app/models/schemas/users.py
import { Controller, HttpCode, Post } from '@nestjs/common';
import { TokenService } from '../../business/token.service';
import { UsersService } from '../../business/users.service';
import { JsonBody } from '../auth/params';
import { LoginRequest, RegistrationRequest } from '../dto/users.dto';
import { userBody } from '../presenters';
import { validation } from '../validation/request-validation';

@Controller('api/users')
export class AuthenticationController {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(@JsonBody(validation()) { user }: LoginRequest) {
    const found = await this.users.login(user.email, user.password);
    return userBody(found, this.tokens.forUser(found.username));
  }

  @Post()
  @HttpCode(201)
  async register(@JsonBody(validation()) { user }: RegistrationRequest) {
    const created = await this.users.register(user.username, user.email, user.password);
    return userBody(created, this.tokens.forUser(created.username));
  }
}

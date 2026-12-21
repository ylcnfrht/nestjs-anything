// ported from: Features/Users/UsersController.cs, Features/Users/UserController.cs
import { Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { Authorize, CurrentPersonId } from '../auth/auth';
import { JsonBody } from '../common/model-binding';
import { LoginRequest, RegisterRequest, UpdateUserRequest, UserShapes } from './users.dto';
import { UsersService } from './users.service';

@Controller('api')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post('users')
  @HttpCode(201)
  register(@JsonBody('command', UserShapes.register, 'User') body: RegisterRequest) {
    return this.users.register(body);
  }

  @Post('users/login')
  @HttpCode(200)
  login(@JsonBody('command', UserShapes.login, 'User') body: LoginRequest) {
    return this.users.login(body);
  }

  @Get('user')
  @Authorize()
  current(@CurrentPersonId() personId: number) {
    return this.users.current(personId);
  }

  @Put('user')
  @Authorize()
  update(@CurrentPersonId() personId: number, @JsonBody('command', UserShapes.update, 'User') body: UpdateUserRequest) {
    return this.users.update(personId, body);
  }
}

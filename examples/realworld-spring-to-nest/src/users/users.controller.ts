import { Controller, Get, Headers, HttpCode, Post, Put } from '@nestjs/common';
import { JsonRoot } from '../common/http';
import { CurrentUser, tokenOf } from '../auth/auth';
import { User } from './users.repository';
import { LoginDto, RegisterDto, UpdateUserDto } from './users.dto';
import { UsersService } from './users.service';

@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post('users')
  @HttpCode(201)
  register(@JsonRoot('user') dto: RegisterDto) {
    return this.users.register(dto);
  }

  @Post('users/login')
  @HttpCode(200)
  login(@JsonRoot('user') dto: LoginDto) {
    return this.users.login(dto);
  }

  // The token in the answer is the one the request came with.
  @Get('user')
  current(@CurrentUser() me: User, @Headers('authorization') auth: string) {
    return this.users.current(me, tokenOf(auth));
  }

  @Put('user')
  update(@CurrentUser() me: User, @Headers('authorization') auth: string, @JsonRoot('user') dto: UpdateUserDto) {
    return this.users.update(me, dto, tokenOf(auth));
  }
}

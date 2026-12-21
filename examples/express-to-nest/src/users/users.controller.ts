import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { User, UsersService } from './users.service';

@Controller('api/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(): User[] {
    return this.users.list();
  }

  // Number(), not ParseIntPipe: legacy answers 404 (not 400) for ids like "abc".
  @Get(':id')
  find(@Param('id') id: string): User {
    const user = this.users.find(Number(id));
    if (!user) throw new NotFoundException('not found');
    return user;
  }

  // Nest's default POST status is 201, the same as the legacy res.status(201): no @HttpCode needed.
  @Post()
  create(@Body() body: Partial<User>): User {
    return this.users.add(body ?? {});
  }
}

import { Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { CurrentUser } from '../auth/auth';
import { ResourceNotFound } from '../common/errors';
import { User, UsersRepository } from '../users/users.repository';
import { ProfileJson } from '../articles/articles.dto';

@Controller('profiles/:username')
export class ProfilesController {
  constructor(private readonly users: UsersRepository) {}

  private async target(username: string) {
    const u = await this.users.byUsername(username);
    if (!u) throw new ResourceNotFound();
    return u;
  }
  private async answer(username: string, me?: User) {
    const u = await this.target(username);
    return { profile: plainToInstance(ProfileJson, { ...u, following: !!me && (await this.users.isFollowing(me.id, u.id)) }, { excludeExtraneousValues: true }) };
  }

  @Get()
  get(@Param('username') username: string, @CurrentUser() me?: User) {
    return this.answer(username, me);
  }

  @Post('follow')
  @HttpCode(200)
  async follow(@Param('username') username: string, @CurrentUser() me: User) {
    await this.users.follow(me.id, (await this.target(username)).id);
    return this.answer(username, me);
  }

  // Not following is a 404, like an unknown user.
  @Delete('follow')
  async unfollow(@Param('username') username: string, @CurrentUser() me: User) {
    const target = await this.target(username);
    if (!(await this.users.isFollowing(me.id, target.id))) throw new ResourceNotFound();
    await this.users.unfollow(me.id, target.id);
    return this.answer(username, me);
  }
}

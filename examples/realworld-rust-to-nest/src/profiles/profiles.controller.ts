// ported from: src/routes/profiles.rs
import { Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, OptionalAuthGuard, UserId } from '../common/auth/auth.guard';
import { NotFound } from '../common/errors/http-error';
import { profileJson } from '../database/json';
import { ProfilesService } from './profiles.service';

@Controller('api/profiles/:username')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  @UseGuards(OptionalAuthGuard)
  async get(@Param('username') username: string, @UserId() userId?: number) {
    const found = await this.profiles.find(username, userId);
    if (!found) throw new NotFound();
    return { profile: profileJson(found.user, found.following) };
  }

  @Post('follow')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async follow(@Param('username') username: string, @UserId() userId: number) {
    return { profile: profileJson(await this.profiles.follow(username, userId), true) };
  }

  @Delete('follow')
  @UseGuards(AuthGuard)
  async unfollow(@Param('username') username: string, @UserId() userId: number) {
    return { profile: profileJson(await this.profiles.unfollow(username, userId), false) };
  }
}

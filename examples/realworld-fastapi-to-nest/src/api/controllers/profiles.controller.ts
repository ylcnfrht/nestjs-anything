// ported from: app/api/routes/profiles.py, app/models/schemas/profiles.py
import { Controller, Delete, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import type { Profile, User } from '../../business/models';
import { ProfilesService } from '../../business/profiles.service';
import { OptionalUserGuard, ProfileGuard, UserGuard } from '../auth/guards';
import { CurrentUser, LoadedProfile } from '../auth/params';
import { profileJson } from '../presenters';

@Controller('api/profiles/:username')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  @UseGuards(OptionalUserGuard, ProfileGuard)
  get(@LoadedProfile() profile: Profile) {
    return { profile: profileJson(profile) };
  }

  @Post('follow')
  @HttpCode(200)
  @UseGuards(OptionalUserGuard, ProfileGuard, UserGuard)
  async follow(@LoadedProfile() profile: Profile, @CurrentUser() user: User) {
    return { profile: profileJson(await this.profiles.follow(profile, user)) };
  }

  @Delete('follow')
  @UseGuards(OptionalUserGuard, ProfileGuard, UserGuard)
  async unfollow(@LoadedProfile() profile: Profile, @CurrentUser() user: User) {
    return { profile: profileJson(await this.profiles.unfollow(profile, user)) };
  }
}

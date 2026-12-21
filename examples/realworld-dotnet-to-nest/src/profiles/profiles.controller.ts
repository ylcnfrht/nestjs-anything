// ported from: Features/Profiles/ProfilesController.cs, Features/Profiles/Details.cs, Features/Followers/FollowersController.cs
import { Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { Authorize, CurrentPersonId } from '../auth/auth';
import { RouteValue } from '../common/model-binding';
import { ProfilesService } from './profiles.service';

@Controller('api/profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get(':username')
  get(@RouteValue('username') username: string, @CurrentPersonId() viewer?: number) {
    return this.profiles.read(username, viewer);
  }

  @Post(':username/follow')
  @HttpCode(200)
  @Authorize()
  follow(@RouteValue('username') username: string, @CurrentPersonId() viewer: number) {
    return this.profiles.follow(username, viewer);
  }

  @Delete(':username/follow')
  @Authorize()
  unfollow(@RouteValue('username') username: string, @CurrentPersonId() viewer: number) {
    return this.profiles.unfollow(username, viewer);
  }
}

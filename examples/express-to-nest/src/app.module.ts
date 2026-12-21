import { Controller, Get, Module } from '@nestjs/common';
import { UsersModule } from './users/users.module';

// Unknown paths (GET /nope) are not recorded: Express answers them with its default HTML page, Nest with its
// own 404. Neither is part of the API, and in production `nestjs-anything serve` sends every path Nest has
// not ported to the legacy app anyway, so Nest never answers an unknown route.
@Controller('health')
export class HealthController {
  @Get()
  health() {
    return { ok: true };
  }
}

@Module({ imports: [UsersModule], controllers: [HealthController] })
export class AppModule {}

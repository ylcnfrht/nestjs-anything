// ported from: src/config.rs (AppState::manage), src/auth.rs
import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthGuard, OptionalAuthGuard } from './auth.guard';
import { TokenService } from './token.service';

@Global()
@Module({
  // Auth::token: EncodingKey::from_base64_secret(SECRET_KEY), no iat claim
  imports: [JwtModule.register({ secret: Buffer.from(process.env.SECRET_KEY ?? '', 'base64'), signOptions: { noTimestamp: true } })],
  providers: [TokenService, AuthGuard, OptionalAuthGuard],
  exports: [TokenService, AuthGuard, OptionalAuthGuard],
})
export class AuthModule {}

// ported from: src/main/java/io/spring/graphql/MeDatafetcher.java, src/main/java/io/spring/graphql/UserMutation.java, src/main/java/io/spring/graphql/ProfileDatafetcher.java, src/main/java/io/spring/graphql/RelationMutation.java, src/main/java/io/spring/graphql/TagDatafetcher.java
import { Args, Context, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { JwtService } from '../auth/jwt.service';
import { User, UsersRepository, passwordMatches } from '../users/users.repository';
import { RegisterDto } from '../users/users.dto';
import { ArticlesRepository } from '../articles/articles.repository';
import { hashKeyOrder, splitDropTrailing } from '../common/text';
import { CTX, GqlContext, profileOf } from './results';
import { Legacy, javaError } from './legacy-errors';

type UserCtx = { [CTX]: User };

@Resolver()
export class UserQueries {
  constructor(
    private readonly users: UsersRepository,
    private readonly articles: ArticlesRepository,
  ) {}

  // The legacy resolver takes the Authorization header as a required argument: without one it fails; with a token
  // that is not valid it answers null. The token in the answer is the one the caller sent.
  @Query('me')
  async me(@Context() ctx: GqlContext) {
    const header = ctx.req.headers.authorization;
    if (header == null) throw javaError('com.netflix.graphql.dgs.exceptions.DgsInvalidInputArgumentException', "Required header 'Authorization' was not provided");
    if (!ctx.user) return null;
    const u = await this.users.byId(ctx.user.id);
    if (!u) throw Legacy.notFound();
    return { email: u.email, username: u.username, token: splitDropTrailing(header, ' ')[1], [CTX]: ctx.user };
  }

  @Query('profile')
  async profile(@Args('username') username: string, @Context() ctx: GqlContext) {
    return { profile: await profileOf(this.users, username, ctx.user) };
  }

  @Query('tags')
  tags() {
    return this.articles.tagNames();
  }
}

@Resolver('UserPayload')
export class UserPayloadFields {
  constructor(private readonly jwt: JwtService) {}
  @ResolveField('user')
  user(@Parent() p: UserCtx) {
    const u = p[CTX];
    return { email: u.email, username: u.username, token: this.jwt.toToken(u.id), [CTX]: u };
  }
}

@Resolver('User')
export class UserFields {
  constructor(private readonly users: UsersRepository) {}
  @ResolveField('profile')
  profile(@Parent() u: UserCtx, @Context() ctx: GqlContext) {
    return profileOf(this.users, u[CTX].username, ctx.user);
  }
}

@Resolver('UserResult')
export class UserResultType {
  @ResolveField('__resolveType')
  resolveType(value: object) {
    return CTX in value ? 'UserPayload' : 'Error';
  }
}

@Resolver()
export class UserMutations {
  constructor(private readonly users: UsersRepository) {}

  // Validation errors come back as data (type Error), not as GraphQL errors.
  @Mutation('createUser')
  async createUser(@Args('input') input: { email: string; username: string; password: string } | null) {
    if (input == null) throw javaError('java.lang.NullPointerException', 'Cannot invoke "io.spring.graphql.types.CreateUserInput.getEmail()" because "input" is null');
    const dto = plainToInstance(RegisterDto, input);
    const errors = await validate(dto);
    if (errors.length) {
      const byField = new Map<string, string[]>();
      for (const e of errors) for (const m of Object.values(e.constraints ?? {})) byField.set(e.property, [...(byField.get(e.property) ?? []), m]);
      return { message: 'BAD_REQUEST', errors: hashKeyOrder([...byField.keys()]).map((key) => ({ key, value: byField.get(key) })) };
    }
    return { [CTX]: await this.users.create(dto.email, dto.username, dto.password) };
  }

  @Mutation('login')
  async login(@Args('password') password: string, @Args('email') email: string) {
    const u = await this.users.byEmail(email);
    if (!u || !passwordMatches(password, u.password)) throw Legacy.invalidLogin();
    return { [CTX]: u };
  }

  // Anonymous callers get null, not an error. Email and username must not belong to someone else; nothing else is
  // checked here (the REST endpoint's email format check is not on this path).
  @Mutation('updateUser')
  async updateUser(@Args('changes') changes: { email?: string | null; username?: string | null; password?: string | null; image?: string | null; bio?: string | null }, @Context() ctx: GqlContext) {
    const me = ctx.user;
    if (!me) return null;
    const taken: [string, string][] = [];
    const byEmail = changes.email ? await this.users.byEmail(changes.email) : null;
    const byName = changes.username ? await this.users.byUsername(changes.username) : null;
    if (byEmail && byEmail.id !== me.id) taken.push(['email', 'email already exist']);
    if (byName && byName.id !== me.id) taken.push(['username', 'username already exist']);
    if (taken.length) throw Legacy.constraint('updateUser.command', taken);
    await this.users.update(me.id, changes);
    return { [CTX]: (await this.users.byId(me.id))! };
  }

  @Mutation('followUser')
  async follow(@Args('username') username: string, @Context() ctx: GqlContext) {
    if (!ctx.user) throw Legacy.authentication();
    const target = await this.users.byUsername(username);
    if (!target) throw Legacy.notFound();
    await this.users.follow(ctx.user.id, target.id);
    return { profile: await profileOf(this.users, username, ctx.user) };
  }

  // Not following is "not found", like an unknown user.
  @Mutation('unfollowUser')
  async unfollow(@Args('username') username: string, @Context() ctx: GqlContext) {
    if (!ctx.user) throw Legacy.authentication();
    const target = await this.users.byUsername(username);
    if (!target) throw Legacy.notFound();
    if (!(await this.users.isFollowing(ctx.user.id, target.id))) throw Legacy.notFound();
    await this.users.unfollow(ctx.user.id, target.id);
    return { profile: await profileOf(this.users, username, ctx.user) };
  }
}

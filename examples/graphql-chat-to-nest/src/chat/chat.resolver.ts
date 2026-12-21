// ported from: resolvers.go
import { Args, Info, Mutation, Query, ResolveField, Resolver, Subscription } from '@nestjs/graphql';
import { getDirectiveValues, type GraphQLResolveInfo } from 'graphql';
import { ChatService } from './chat.service';

@Resolver()
export class ChatResolver {
  constructor(private readonly chat: ChatService) {}

  @Query('room')
  room(@Args('name') name: string) {
    return this.chat.room(name);
  }

  @Mutation('post')
  post(@Args('text') text: string, @Args('username') username: string, @Args('roomName') roomName: string) {
    return this.chat.post(text, username, roomName);
  }

  // subscription @user(username: "ann") { ... }: the directive on the operation says who is listening.
  @Subscription('messageAdded', { resolve: (message: unknown) => message })
  messageAdded(@Args('roomName') roomName: string, @Info() info: GraphQLResolveInfo) {
    const user = getDirectiveValues(info.schema.getDirective('user')!, info.operation, info.variableValues);
    // NEST_VARIANT=wrong (scripts/try-graphql-subscriptions.mjs only): everybody hears everything; the gate must refuse it.
    return this.chat.join(roomName, process.env.NEST_VARIANT === 'wrong' ? '' : ((user?.username as string) ?? ''));
  }
}

// The legacy schema nests the Subscription type in both objects.
@Resolver('Chatroom')
export class ChatroomResolver {
  @ResolveField('subscription')
  subscription() {
    return {};
  }
}
@Resolver('Message')
export class MessageResolver {
  @ResolveField('subscription')
  subscription() {
    return {};
  }
}

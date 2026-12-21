import { MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';

// Default namespace: the return value is the ack.
@WebSocketGateway()
export class HelloGateway {
  @SubscribeMessage('hello')
  hello(@MessageBody() name: unknown) {
    return { greeting: `hello ${name}` };
  }
}

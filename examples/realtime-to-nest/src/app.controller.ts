import { Controller, Get, MessageEvent, Sse, UseInterceptors } from '@nestjs/common';
import { Observable, interval, map } from 'rxjs';
import { LegacySseHeaders } from './legacy-sse-headers.interceptor';

// NEST_VARIANT=wrong flips `even`: only scripts/try-realtime.mjs sets it, to show the gate catches a wrong port.
const wrong = process.env.NEST_VARIANT === 'wrong';

@Controller()
export class AppController {
  @Get('health')
  health() {
    return { ok: true, service: 'chat' };
  }

  // One `tick` every 50 ms, like the legacy endpoint; Nest unsubscribes when the client leaves.
  @Sse('events')
  @UseInterceptors(LegacySseHeaders)
  events(): Observable<MessageEvent> {
    return interval(50).pipe(
      map((i) => {
        const n = i + 1;
        return { type: 'tick', id: String(n), data: { n, even: (n % 2 === 0) !== wrong } };
      }),
    );
  }
}

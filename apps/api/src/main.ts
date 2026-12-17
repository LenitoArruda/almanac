import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule, ObserveInstrument } from './app.module.js';
import { buildCorsOptions } from './cors.js';

async function bootstrap() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required');
  }

  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  // Live telemetry (spec 026) uses plain WebSockets (`ws`), not Socket.IO.
  app.useWebSocketAdapter(new WsAdapter(app));
  const cors = buildCorsOptions(process.env.WEB_ORIGIN);
  if (cors) {
    app.enableCors(cors);
  }
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();

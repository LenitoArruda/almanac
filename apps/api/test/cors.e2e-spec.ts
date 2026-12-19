import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { buildCorsOptions } from '../src/cors.js';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

async function createApp(webOrigin: string | undefined) {
  const moduleRef = await Test.createTestingModule({
    controllers: [PingController],
  }).compile();
  const app: INestApplication<App> = moduleRef.createNestApplication();
  const cors = buildCorsOptions(webOrigin);
  if (cors) {
    app.enableCors(cors);
  }
  await app.init();
  return app;
}

describe('CORS (e2e)', () => {
  const allowed = 'http://localhost:5173';
  let app: INestApplication<App>;

  afterEach(async () => {
    await app.close();
  });

  describe('with WEB_ORIGIN configured', () => {
    beforeEach(async () => {
      app = await createApp(allowed);
    });

    it('allows the configured origin', async () => {
      const response = await request(app.getHttpServer())
        .get('/ping')
        .set('Origin', allowed)
        .expect(200);

      expect(response.headers['access-control-allow-origin']).toBe(allowed);
    });

    it('allows credentials so the session cookie reaches the API (spec 016)', async () => {
      const response = await request(app.getHttpServer())
        .get('/ping')
        .set('Origin', allowed)
        .expect(200);

      expect(response.headers['access-control-allow-credentials']).toBe('true');
    });

    it('does not allow another origin', async () => {
      const response = await request(app.getHttpServer())
        .get('/ping')
        .set('Origin', 'http://evil.example')
        .expect(200);

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('answers the preflight for PATCH and DELETE from the allowed origin', async () => {
      const response = await request(app.getHttpServer())
        .options('/ping')
        .set('Origin', allowed)
        .set('Access-Control-Request-Method', 'PATCH')
        .set('Access-Control-Request-Headers', 'content-type')
        .expect(204);

      expect(response.headers['access-control-allow-origin']).toBe(allowed);
      expect(response.headers['access-control-allow-methods']).toContain(
        'PATCH',
      );
      expect(response.headers['access-control-allow-methods']).toContain(
        'DELETE',
      );
    });

    it('does not answer the preflight for another origin', async () => {
      const response = await request(app.getHttpServer())
        .options('/ping')
        .set('Origin', 'http://evil.example')
        .set('Access-Control-Request-Method', 'PATCH');

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('without WEB_ORIGIN', () => {
    it('does not enable CORS at all', async () => {
      app = await createApp(undefined);

      const response = await request(app.getHttpServer())
        .get('/ping')
        .set('Origin', allowed)
        .expect(200);

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});

import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { TELEMETRY_CONFIG, readTelemetryConfig } from './telemetry.config.js';
import { TelemetryController } from './telemetry.controller.js';
import { TelemetryGateway } from './telemetry.gateway.js';
import { TelemetryHub } from './telemetry.hub.js';
import { TelemetrySnapshotService } from './telemetry-snapshot.service.js';
import { TelemetryBusModule } from './telemetry-bus.module.js';

/**
 * Live view of the agents (spec 026): the snapshot route and the WebSocket.
 * The bus itself lives in `TelemetryBusModule`, so that the agents module can
 * publish without depending on this one.
 */
@Module({
  imports: [AgentsModule, TelemetryBusModule],
  controllers: [TelemetryController],
  providers: [
    { provide: TELEMETRY_CONFIG, useFactory: () => readTelemetryConfig() },
    TelemetrySnapshotService,
    TelemetryHub,
    TelemetryGateway,
  ],
})
export class TelemetryModule {}

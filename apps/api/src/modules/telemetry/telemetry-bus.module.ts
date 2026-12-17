import { Module } from '@nestjs/common';
import { TelemetryService } from './telemetry.service.js';

/** The in-process telemetry bus, published to by the agents module (spec 026). */
@Module({ providers: [TelemetryService], exports: [TelemetryService] })
export class TelemetryBusModule {}

import { Controller, Get } from '@nestjs/common';
import { CurrentAccount } from '../auth/decorators.js';
import type { AccountPrincipal } from '../auth/auth.types.js';
import { TelemetrySnapshotService } from './telemetry-snapshot.service.js';
import type { LiveSnapshot } from './telemetry.types.js';

/** Initial state of the live view (spec 026, CA1, CA14). Private like every route. */
@Controller('telemetry')
export class TelemetryController {
  constructor(private readonly snapshots: TelemetrySnapshotService) {}

  /** Every agent of the account with its current run state. */
  @Get('agents')
  agents(@CurrentAccount() account: AccountPrincipal): Promise<LiveSnapshot> {
    return this.snapshots.snapshot(account.id);
  }
}

import { PARTY_WEIGHTS_GATEWAY } from './features/party/application/party-weights.gateway';
import { PARTY_BILLS_GATEWAY } from './features/party/domain/party-bills.model';
import { DemoPartyBillsAdapter } from './features/party/data/demo-party-bills.adapter';
import { PARTY_SETTLEMENT_GATEWAY } from './features/party/application/party-settlement.gateway';
import { DemoPartySettlementAdapter } from './features/party/data/demo-party-settlement.adapter';
import { SupabasePartySettlementAdapter } from './features/party/data/supabase-party-settlement.adapter';
import { SupabasePartyBillsAdapter } from './features/party/data/supabase-party-bills.adapter';
import { DemoPartyWeightsAdapter } from './features/party/data/demo-party-weights.adapter';
import { SupabasePartyWeightsAdapter } from './features/party/data/supabase-party-weights.adapter';
import { ApplicationConfig, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { AUTH_PORT, PARTY_GATEWAY } from './features/party/application/party-gateway';
import { AuthPort } from './core/auth/auth.port';
import { DemoAuthAdapter } from './core/auth/demo-auth.adapter';
import { SupabaseAuthAdapter } from './core/auth/supabase-auth.adapter';
import { DemoPartyAdapter } from './features/party/data/demo-party.adapter';
import { SupabasePartyAdapter } from './features/party/data/supabase-party.adapter';

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: PARTY_SETTLEMENT_GATEWAY, useFactory: () => SupabaseAuthAdapter.configured
      ? inject(SupabasePartySettlementAdapter) : inject(DemoPartySettlementAdapter) },
    { provide: PARTY_BILLS_GATEWAY, useFactory: () => SupabaseAuthAdapter.configured ? inject(SupabasePartyBillsAdapter) : inject(DemoPartyBillsAdapter) },
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    {
      provide: PARTY_WEIGHTS_GATEWAY,
      useFactory: () =>
        SupabaseAuthAdapter.configured
          ? inject(SupabasePartyWeightsAdapter)
          : inject(DemoPartyWeightsAdapter),
    },
    {
      provide: AUTH_PORT,
      useFactory: (): AuthPort =>
        SupabaseAuthAdapter.configured ? inject(SupabaseAuthAdapter) : inject(DemoAuthAdapter),
    },
    {
      provide: PARTY_GATEWAY,
      useFactory: () =>
        SupabasePartyAdapter.configured ? inject(SupabasePartyAdapter) : inject(DemoPartyAdapter),
    },
  ],
};



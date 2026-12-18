import { Routes } from '@angular/router';
import { PartyHomeComponent } from './features/party/presentation/party-home.component';
import { authenticatedGuard } from './core/auth/authenticated.guard';

export const routes: Routes = [
  { path: '', component: PartyHomeComponent },
  { path: 'join/:roomCode', component: PartyHomeComponent },
  { path: 'party/:partyId', component: PartyHomeComponent, canActivate: [authenticatedGuard] },
  { path: '**', redirectTo: '' },
];

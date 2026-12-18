import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AUTH_PORT } from '../../features/party/application/party-gateway';

export const authenticatedGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AUTH_PORT);
  const router = inject(Router);
  return auth.currentAccount()
    ? true
    : router.createUrlTree(['/'], { queryParams: { returnUrl: state.url } });
};

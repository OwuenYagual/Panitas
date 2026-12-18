import { Injectable, inject } from '@angular/core';
import { PARTY_BILLS_GATEWAY, BillsError } from '../domain/party-bills.model';
import { BillMutation } from '../domain/party-bills.model';
@Injectable({providedIn:'root'})
export class PartyBillsUseCases {
 private readonly gateway=inject(PARTY_BILLS_GATEWAY,{optional:true});
 load(id:string){if(!this.gateway)throw new BillsError('STORAGE_UNAVAILABLE');return this.gateway.getSnapshot(id)}
 mutate(input:BillMutation){if(!this.gateway)throw new BillsError('STORAGE_UNAVAILABLE');return this.gateway.mutate(input)}
 markRead(id:string,ids:string[]){if(!this.gateway)throw new BillsError('STORAGE_UNAVAILABLE');return this.gateway.markNoticesRead(id,ids)}
 observe(id:string,listener:(event:any)=>void){if(!this.gateway)return()=>{};return this.gateway.observe(id,listener)}
}


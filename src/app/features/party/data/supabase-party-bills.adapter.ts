import { Injectable } from '@angular/core';
import { SupabaseAuthAdapter } from '../../../core/auth/supabase-auth.adapter';
import { environment } from '../../../../environments/environment';
import { BillImpactRequired, PartyBillsGateway } from '../domain/party-bills.model';
import { BillMutation, BillsError, BillsEvent, BillsSnapshot } from '../domain/party-bills.model';
@Injectable({providedIn:'root'})
export class SupabasePartyBillsAdapter implements PartyBillsGateway {
 constructor(private readonly auth:SupabaseAuthAdapter){}
 getSnapshot(id:string){return this.rpc('get_party_bills',{p_party_id:id})}
 async mutate(input:BillMutation){const res=await this.rpc('mutate_party_bill',{p_party_id:input.partyId,p_request_id:input.requestId,p_expected_bills_revision:input.expectedBillsRevision,p_kind:input.kind,p_bill_id:input.kind==='create'?null:input.billId,p_draft:input.kind==='delete'?null:input.draft,...(input.impactToken===undefined?{}:{p_impact_token:input.impactToken})});return {snapshot:res.snapshot as BillsSnapshot,replay:!!res.replay}}
 markNoticesRead(id:string,ids:string[]){return this.rpc('mark_party_bill_notices_read',{p_party_id:id,p_notice_ids:ids})}
observe(id:string,listener:(e:BillsEvent)=>void){
  let stopped=false,busy=false,socket:WebSocket|null=null,retry=0,heartbeat=0;
  const refresh=async()=>{if(stopped||busy)return;busy=true;try{listener({kind:'snapshot',snapshot:await this.getSnapshot(id)})}catch{}finally{busy=false}};
  const connect=async()=>{try{const token=await this.auth.sessionAccessToken();if(stopped||!token)return;const url=new URL('/realtime/v1/websocket',environment.supabaseUrl.replace(/^http/,'ws'));url.searchParams.set('apikey',environment.supabaseAnonKey);url.searchParams.set('vsn','1.0.0');const ws=new WebSocket(url);socket=ws;ws.addEventListener('open',()=>{if(stopped){ws.close();return}ws.send(JSON.stringify({topic:`realtime:party:${id}`,event:'phx_join',ref:'1',payload:{access_token:token,config:{private:true,broadcast:{self:false},presence:{key:''},postgres_changes:[{event:'*',schema:'public',table:'party_bills_state',filter:`party_id=eq.${id}`},{event:'*',schema:'public',table:'party_bill_notices',filter:`party_id=eq.${id}`} ]}}}));listener({kind:'connection',state:'connected'});void refresh();heartbeat=window.setInterval(()=>{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({topic:'phoenix',event:'heartbeat',payload:{},ref:String(Date.now())}))},25000)});ws.addEventListener('message',e=>{try{const x=JSON.parse((e as MessageEvent<string>).data);if(x.event==='postgres_changes')void refresh()}catch{}});ws.addEventListener('close',()=>{window.clearInterval(heartbeat);if(!stopped){listener({kind:'connection',state:'reconnecting'});retry=window.setTimeout(()=>void connect(),2000)}});ws.addEventListener('error',()=>ws.close())}catch{if(!stopped)retry=window.setTimeout(()=>void connect(),2000)}};
  void connect();void refresh();const timer=window.setInterval(()=>void refresh(),2000);
  return()=>{stopped=true;window.clearInterval(timer);window.clearInterval(heartbeat);window.clearTimeout(retry);socket?.close()}
 }
 private async rpc(name:string,body:unknown):Promise<any>{try{const token=await this.auth.sessionAccessToken();if(!token)throw new BillsError('UNAUTHENTICATED');const r=await fetch(`${environment.supabaseUrl}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:environment.supabaseAnonKey,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});const raw=await r.json().catch(()=>null);if(!r.ok){const msg=raw&&typeof raw==='object'&&'message'in raw?String(raw.message):'';if(msg==='IMPACT_REQUIRED'&&typeof raw.details==='string')throw new BillImpactRequired(JSON.parse(raw.details));const known=['PARTY_FINALIZED','FORBIDDEN','WEIGHTS_UNCONFIRMED','INVALID_BILL','INVALID_REQUEST','BILL_NOT_FOUND','VERSION_CONFLICT','ROOM_NOT_FOUND'].find(x=>msg===x);throw new BillsError((known??(r.status===401?'UNAUTHENTICATED':'STORAGE_UNAVAILABLE')) as any)}return raw}catch(e){if(e instanceof BillsError || e instanceof BillImpactRequired)throw e;throw new BillsError('STORAGE_UNAVAILABLE')}}
}



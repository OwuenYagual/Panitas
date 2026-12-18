export const fixture=(count)=>{
 const id='93000000-0000-4000-8000-000000000001';
 const owner='92000000-0000-4000-8000-000000000001';
 const names=['Anfitrión de prueba móvil','María Fernanda de los Ángeles','NombreMuyLargoSinEspaciosParaProbarLaFilaXX','Alex','Alex','Participante de prueba número seis'];
 const people=Array.from({length:count},(_,i)=>({accountId:`92000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,displayName:(names[i]??`Participante de nombre largo ${i+1}`).slice(0,40),joinedAt:new Date(Date.UTC(2026,11,16,12,0,i)).toISOString()}));
 const users=people.map(p=>({id:p.accountId,email:`mobile-${p.accountId}@example.invalid`,displayName:p.displayName,salt:'acceptance-fixture',passwordDigest:''}));
 const party={id,name:'Aceptación móvil USB',ownerId:owner,currencyCode:'USD',startsAt:'2026-12-16T12:00:00.000Z',description:null,roomCode:'987654',phase:'WEIGHT_CONFIGURATION',createdAt:'2026-12-16T12:00:00.000Z',participants:people,weights:{partyId:id,revision:0,blocks:people.map(p=>({kind:'single',accountId:p.accountId,weight:1})),confirmedAt:null,confirmedBy:null,lastRequestId:null,lastExpectedRevision:null}};
 localStorage.setItem('panitas.demo.users.v1',JSON.stringify(users));localStorage.setItem('panitas.demo.session.v1',owner);localStorage.setItem('panitas.demo.parties.v1',JSON.stringify([party]));
 return '/party/'+id;
};


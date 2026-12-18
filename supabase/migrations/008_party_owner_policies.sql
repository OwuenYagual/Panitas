-- Writes are available only through the security-definer RPC functions.
create policy "owner can update party phase"
on public.parties for update to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

revoke insert, update, delete on public.parties from anon, authenticated;
revoke insert, update, delete on public.party_participants from anon, authenticated;

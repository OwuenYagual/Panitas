create policy "profile owner can read"
on public.profiles for select to authenticated
using (id = (select auth.uid()));

create policy "profile owner can insert"
on public.profiles for insert to authenticated
with check (id = (select auth.uid()));

create policy "profile owner can update"
on public.profiles for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

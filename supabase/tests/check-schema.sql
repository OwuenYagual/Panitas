-- Read-only check. Run in the SQL Editor of the Panitas Supabase project.
-- Does not read account data, modify the schema, or require sharing credentials.
with required_tables(nombre) as (
 values ('profiles'), ('parties'), ('party_participants'), ('party_weight_configurations'), ('party_bills'), ('party_bill_allocations'), ('party_bills_state'), ('party_bill_notices'), ('party_bill_requests'), ('party_settlement_state'), ('party_payment_events'), ('party_coverages'), ('party_coverage_lines'), ('party_coverage_decisions'), ('party_settlement_notices'), ('party_settlement_requests'), ('party_final_snapshots')
), required_functions(nombre) as (
 values ('create_party'), ('join_party'), ('close_party'), ('get_party_weights'), ('confirm_party_weights'), ('get_party_bills'), ('mutate_party_bill'), ('mark_party_bill_notices_read'), ('get_party_settlement'), ('set_party_payment'), ('offer_party_coverage'), ('decide_party_coverage'), ('finalize_party'), ('list_settlement_notices'), ('read_settlement_notice'), ('preview_party_bill_impact')
)
select 'tabla' as tipo, t.nombre,
       to_regclass('public.' || t.nombre) is not null as existe,
       null::text as argumentos
from required_tables t
union all
select 'funcion' as tipo, f.nombre,
       exists (
         select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = f.nombre
       ) as existe,
       (
         select string_agg(pg_get_function_identity_arguments(p.oid), '; ' order by p.oid)
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = f.nombre
       ) as argumentos
from required_functions f
union all
select 'columna', 'party_bills.included_participant_ids',
       exists (
         select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'party_bills'
           and column_name = 'included_participant_ids' and udt_name = '_uuid'
       ),
       null::text
order by tipo, nombre;


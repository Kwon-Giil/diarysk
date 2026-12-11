-- Deleting a plan clears the link on the week it carried forward.
-- Multiple nulls stay allowed on the unique index.

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'plans_carried_from_fk'
  ) then
    alter table plans
      add constraint plans_carried_from_fk
      foreign key (carried_from_plan_id) references plans (id) on delete set null;
  end if;
end $$;

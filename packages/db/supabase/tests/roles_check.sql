-- Manual verification of the role rules in 0001_baseline.sql (Supabase SQL editor). Rolled back.
-- Replace <org_id> with a real org, <admin_user> with an ADMIN (not owner)
-- member of it, <member_id> with any non-owner membership id in it, and
-- <owner_membership_id> with that org's owner membership id.
begin;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<admin_user>', 'role', 'authenticated')::text, true);

-- (a) an admin cannot create an owner          -> ERROR: new row violates row-level security policy
-- insert into memberships (org_id, user_id, role) values ('<org_id>', gen_random_uuid(), 'owner');
-- (a) an admin cannot promote someone to owner -> 0 rows updated / RLS error
-- update memberships set role = 'owner' where id = '<member_id>';
-- (b) an admin cannot demote or remove the owner -> 0 rows affected
update memberships set role = 'viewer' where id = '<owner_membership_id>';  -- UPDATE 0
delete from memberships where id = '<owner_membership_id>';                   -- DELETE 0
rollback;

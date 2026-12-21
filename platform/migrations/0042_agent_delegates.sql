-- Existing definitions permit any specialist visible to the caller.
alter table agents add column delegate_ids bigint[]
  check (delegate_ids is null or cardinality(delegate_ids) between 1 and 12);

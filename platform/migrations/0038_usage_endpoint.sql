-- Leave historical requests unclassified. Only new inserts inherit the API
-- process's endpoint classification. No URLs or credentials are stored.
alter table model_usage add column endpoint_class text
  check (endpoint_class in ('private','external'));
alter table model_usage alter column endpoint_class set default
  nullif(current_setting('virgo.endpoint_class',true),'');

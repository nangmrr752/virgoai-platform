-- Connector Hub Phase 2 network devices: allow NETCONF profile instances.
alter table connector_instances
  drop constraint if exists connector_instances_protocol_check;
alter table connector_instances
  add constraint connector_instances_protocol_check
  check (protocol in
    ('rest','openapi','webhook','syslog','snmp','ssh','netconf'));

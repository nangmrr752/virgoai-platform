-- Connector Hub Phase 3 server + security: allow WinRM profile instances.
alter table connector_instances
  drop constraint if exists connector_instances_protocol_check;
alter table connector_instances
  add constraint connector_instances_protocol_check
  check (protocol in
    ('rest','openapi','webhook','syslog','snmp','ssh','netconf','winrm'));

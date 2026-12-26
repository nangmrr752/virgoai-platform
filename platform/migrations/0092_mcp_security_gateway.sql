-- MCP tool security gateway (Security -> MCP gateway).
create table mcp_gateway_servers (
 id bigserial primary key, team text not null references teams(name),
 name text not null check(char_length(name) between 1 and 120),
 owner text not null default '', endpoint text not null default '',
 transport text not null default 'streamable_http'
  check(transport in ('streamable_http','sse','stdio','custom')),
 trust_level text not null default 'internal'
  check(trust_level in ('trusted','internal','untrusted')),
 status text not null default 'active'
  check(status in ('active','paused','archived')),
 rate_limit_per_min integer not null default 60 check(rate_limit_per_min between 1 and 10000),
 budget_daily integer not null default 1000 check(budget_daily between 1 and 1000000),
 budget_used integer not null default 0 check(budget_used>=0),
 budget_day date not null default current_date,
 created_by integer references people(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(team,name));
create table mcp_gateway_tools (
 id bigserial primary key, team text not null references teams(name),
 server_id bigint not null references mcp_gateway_servers(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 160),
 description text not null default '',
 mode text not null default 'read' check(mode in ('read','write','sensitive')),
 risk_level text not null default 'low' check(risk_level in ('low','medium','high','critical')),
 risk_score integer not null default 0 check(risk_score between 0 and 100),
 input_schema jsonb not null default '{"type":"object","properties":{}}'::jsonb,
 output_policy text not null default 'redact' check(output_policy in ('redact','block_secrets','allow')),
 allowed_agents jsonb not null default '[]'::jsonb,
 data_scopes jsonb not null default '[]'::jsonb,
 status text not null default 'active' check(status in ('active','paused','archived')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(server_id,name));
create index mcp_gateway_tools_team_idx on mcp_gateway_tools(team,status,id desc);
create table mcp_gateway_evaluations (
 id bigserial primary key, team text not null references teams(name),
 server_id bigint references mcp_gateway_servers(id) on delete set null,
 tool_id bigint references mcp_gateway_tools(id) on delete set null,
 identity_id bigint, agent_name text not null default '',
 tool_name text not null default '', mode text not null default 'read',
 data_scope text not null default '', cost integer not null default 1,
 decision text not null check(decision in ('allow','warn','require_approval','block')),
 status text not null default 'recorded'
  check(status in ('recorded','pending_approval','approved','rejected','consumed','blocked','expired')),
 score integer not null default 0 check(score between 0 and 100),
 binding_hash text, incident_id bigint, detail jsonb not null default '{}'::jsonb,
 expires_at timestamptz, created_by integer references people(id),
 via text not null default 'ui', created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index mcp_gateway_eval_team_idx on mcp_gateway_evaluations(team,status,id desc);
create table mcp_gateway_tokens (
 team text primary key references teams(name), token_hash text not null,
 created_by integer references people(id), created_at timestamptz not null default now());

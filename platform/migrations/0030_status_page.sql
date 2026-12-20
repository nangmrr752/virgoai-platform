-- Public status page per workspace: an opt-in, unauthenticated page at
-- /status/<slug> showing admin-curated services, active/recent incidents
-- (title, severity, times only) and maintenance windows. Nothing is public
-- until an admin enables the page; disabling it returns 404.
create table status_pages (
  team text primary key references teams(name),
  slug text not null unique
    check(slug ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])?$'),
  enabled boolean not null default false,
  title text not null default 'Service status'
    check(char_length(title) between 1 and 120),
  description text not null default ''
    check(char_length(description) <= 500),
  updated_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table status_services (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check(char_length(name) between 1 and 80),
  description text not null default ''
    check(char_length(description) <= 300),
  slo_id bigint references slo_definitions(id) on delete set null,
  manual_status text
    check(manual_status in ('operational','degraded','partial','major','maintenance')),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team, name)
);
create index status_services_team on status_services(team, sort, name);

-- A null service_id means the window applies to every service on the page.
create table status_maintenance (
  id bigserial primary key,
  team text not null references teams(name),
  service_id bigint references status_services(id) on delete cascade,
  title text not null check(char_length(title) between 1 and 160),
  starts_at timestamptz not null,
  ends_at timestamptz not null check(ends_at > starts_at),
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index status_maintenance_team_time
  on status_maintenance(team, starts_at, ends_at);

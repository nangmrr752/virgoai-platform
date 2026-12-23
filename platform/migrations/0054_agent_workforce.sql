alter table agents
  add column output_limit integer not null default 0 check (output_limit between 0 and 1000000),
  add column cost_limit numeric(12,6) not null default 0 check (cost_limit between 0 and 100000);
alter table agent_runs add column board_title text check (length(board_title) between 1 and 100);
create index agent_board on agent_runs(team,id desc) where parent_run is null;

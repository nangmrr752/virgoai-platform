alter table ai_policies add column dlp_mode text not null default 'off'
  check (dlp_mode in ('off','mask','block'));

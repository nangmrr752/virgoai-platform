-- Personal conversation folders. The composite key makes it impossible to file
-- a conversation in another person's folder or another module's folder.
create table chat_folders (
  id int generated always as identity primary key,
  person int not null references people(id) on delete cascade,
  module text not null,
  name text not null check (length(name) between 1 and 60),
  created timestamptz not null default now(),
  unique (id, person, module)
);
create unique index chat_folders_name on chat_folders(person, module, lower(name));
create table chat_folder_threads (
  person int not null,
  module text not null,
  thread uuid not null,
  folder int not null,
  primary key (person, module, thread),
  foreign key (folder, person, module) references chat_folders(id, person, module) on delete cascade
);
create index chat_folder_threads_folder on chat_folder_threads(folder);

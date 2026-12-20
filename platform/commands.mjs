// Automation commands for chat messages: /repo, /status, /review, /run
// These run inside runChat() and return structured text answers as chat turns.

const COMMAND_USAGE = {
  repo: "Usage: /repo [project-id]\nShows your repositories and recent activity, or details for one project.",
  status: "Usage: /status [run-id]\nShows your automation runs and their status, or details for one run.",
  review: "Usage: /review <run-id> <approve|reject> [note]\nApprove or reject a pending automation run.",
  run: "Usage: /run <automation-id>\nTrigger a manual run of an enabled automation.",
};

export function parseCommand(prompt) {
  const match = prompt.trim().match(/^\/([a-z]+)\s*(.*)$/);
  if (!match) return null;
  return { command: match[1], args: match[2].trim().split(/\s+/).filter(Boolean) };
}

function isUuid(v) {
  return /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
}

function isPositiveInt(v) {
  return /^[1-9][0-9]*$/.test(v);
}

export async function handleCommand(deps, command, args) {
  const { one, rows, check, field, event, user, req } = deps;
  const handlers = {
    repo: cmdRepo,
    status: cmdStatus,
    review: cmdReview,
    run: cmdRun,
  };
  const handler = handlers[command];
  if (!handler) {
    throw Object.assign(new Error("Unknown command: /" + command), {
      status: 400,
      public: true,
    });
  }
  const result = await handler(deps, args);
  await event(req || {}, "Chat", "Command /" + command);
  return result;
}

async function cmdRepo(deps, args) {
  const { one, rows, check, user } = deps;
  const [projectId] = args;
  if (projectId) {
    check(isPositiveInt(projectId), "Invalid project id", 400);
    const project = await one(
      "select id,title,kind,revision,author,updated_at from resources where id=$1 and (author=$2 or audience in ('all',$3))",
      Number(projectId),
      user.id,
      user.role,
    );
    check(project, "Project not found", 404);
    return {
      text:
        `Repo: ${project.title}\n` +
        `Kind: ${project.kind}\n` +
        `Revision: ${project.revision}\n` +
        `Author: ${project.author}\n` +
        `Updated: ${new Date(project.updated_at).toISOString().slice(0, 10)}`,
    };
  }
  const projects = await rows(
    "select id,title,kind,revision,updated_at from resources where (author=$1 or audience in ('all',$2)) order by updated_at desc limit 10",
    user.id,
    user.role,
  );
  if (!projects.length) return { text: "No repositories found." };
  const lines = projects.map(
    (p) =>
      `- #${p.id} ${p.title} (${p.kind}) r${p.revision} updated ${new Date(
        p.updated_at,
      ).toISOString().slice(0, 10)}`,
  );
  return { text: "Your repositories:\n" + lines.join("\n") };
}

async function cmdStatus(deps, args) {
  const { one, rows, check, user } = deps;
  const [runId] = args;
  if (runId) {
    check(isPositiveInt(runId), "Invalid run id", 400);
    const run = await one(
      `select s.id,s.status,s.trigger_type,s.stage,s.created,s.updated,s.error,a.workflow,r.title
       from studio_runs s
       join studio_automations a on s.automation=a.id
       join resources r on r.id=a.workflow
       where s.id=$1 and a.person=$2`,
      Number(runId),
      user.id,
    );
    check(run, "Run not found", 404);
    return {
      text:
        `Run #${run.id}: ${run.status}\n` +
        `Workflow: ${run.title} (#${run.workflow})\n` +
        `Trigger: ${run.trigger_type}\n` +
        `Stage: ${run.stage ?? "none"}\n` +
        `Created: ${new Date(run.created).toISOString()}\n` +
        `Updated: ${new Date(run.updated).toISOString()}` +
        (run.error ? "\nError: " + run.error : ""),
    };
  }
  const runs = await rows(
    `select s.id,s.status,s.trigger_type,s.stage,s.created,s.updated,s.error,r.title
     from studio_runs s
     join studio_automations a on s.automation=a.id
     join resources r on r.id=a.workflow
     where a.person=$1
     order by s.updated desc
     limit 10`,
    user.id,
  );
  if (!runs.length) return { text: "No automation runs found." };
  const lines = runs.map(
    (r) =>
      `- #${r.id} ${r.status} ${r.title} (${r.trigger_type}) stage=${r.stage ?? "-"}${
        r.error ? " [error]" : ""
      }`,
  );
  return { text: "Your automation runs:\n" + lines.join("\n") };
}

async function cmdReview(deps, args) {
  const { one, rows, check, field, user } = deps;
  const [runId, action, ...noteParts] = args;
  check(runId && isPositiveInt(runId), "Missing or invalid run id", 400);
  check(
    action === "approve" || action === "reject",
    "Action must be approve or reject",
    400,
  );
  const note = field(noteParts.join(" "), 500);

  const pendingRun = await one(
    "select s.id from studio_runs s join studio_automations a on s.automation=a.id where s.id=$1 and studio_decider($2,a.person) and s.status='pending'",
    Number(runId),
    user.id,
  );
  check(pendingRun, "Action unavailable or run already active", 409);

  await one(
    `with decided as (
      update studio_runs s set status=$3,updated=now()
      from studio_automations a
      where a.id=s.automation and s.id=$1 and studio_decider($2,a.person)
        and s.status='pending' and (a.enabled or $3='rejected') returning s.id
    )
    insert into review_history(source,request_id,run_id,reviewer,approved,note)
    select 'Studio',id,id,$2,$3='queued',$4 from decided returning run_id`,
    Number(runId),
    user.id,
    action === "approve" ? "queued" : "rejected",
    note,
  );

  return {
    text: `Run #${runId} ${action === "approve" ? "approved" : "rejected"}${
      note ? " — " + note : ""
    }`,
  };
}

async function cmdRun(deps, args) {
  const { one, check, user } = deps;
  const [automationId] = args;
  check(
    automationId && isPositiveInt(automationId),
    "Missing or invalid automation id",
    400,
  );

  // Same pending/queued logic as automations.mjs manual run action.
  const pendingSql =
    "case when approval and followup is null then 'pending' else 'queued' end";
  const result = await one(
    `insert into studio_runs(automation,trigger_type,input,status)
     select id,'manual',prompt,${pendingSql}
     from studio_automations where id=$1 and person=$2 and enabled
     on conflict do nothing returning id`,
    Number(automationId),
    user.id,
  );
  check(
    result,
    "Action unavailable or automation not found or not enabled",
    409,
  );

  return { text: `Run #${result.id} triggered for automation #${automationId}` };
}

export function commandHelp() {
  return Object.entries(COMMAND_USAGE)
    .map(([c, u]) => `/${c} — ${u.split("\n")[0]}`)
    .join("\n");
}

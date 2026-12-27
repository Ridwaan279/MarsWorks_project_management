import { loadProjectView } from "@/lib/project";
import { KanbanBoard } from "@/components/KanbanBoard";
import { currentViewer, mayDeleteTasks, mayEditProject } from "@/lib/auth/session";
import { readPrefill } from "@/lib/tasks/prefill";
import { defaultTeamId } from "@/lib/team-filter";

export const dynamic = "force-dynamic";

export default async function BoardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [project, params, viewer] = await Promise.all([loadProjectView(), searchParams, currentViewer()]);

  // The scheduler returns a Map; client components need a plain object.
  const scheduled = Object.fromEntries(project.schedule.tasks);

  return (
    <KanbanBoard
      tasks={project.tasks}
      teams={project.teams}
      members={project.members}
      milestones={project.milestones}
      workstreams={project.workstreams}
      scheduled={scheduled}
      asOf={project.asOf.toISOString()}
      initialTaskId={typeof params.task === "string" ? params.task : undefined}
      initialTeamId={defaultTeamId(viewer.member)}
      initialPrefill={readPrefill(params, project, viewer.member?.id)}
      viewerId={viewer.member?.id}
      canEdit={mayEditProject(viewer)}
      canDelete={mayDeleteTasks(viewer)}
    />
  );
}

"use client";

import { useSupabase } from "@/context/SupabaseProvider";
import RecordingWorkflowCompanion from "./RecordingWorkflowCompanion";
import TabShell from "./TabShell";

export default function RecordingWorkflowTab() {
  const { user } = useSupabase();
  return <TabShell eyebrow="Tools" title="Workflow from a Recording"
    subtitle="Teach a workflow from your screen recording, review its steps, and manage saved workflows and institution instances.">
    <RecordingWorkflowCompanion key={user?.id ?? "signed-out"} />
  </TabShell>;
}

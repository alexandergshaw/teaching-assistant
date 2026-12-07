"use client";

import { useSupabase } from "@/context/SupabaseProvider";
import RecordingWorkflowCompanion from "./RecordingWorkflowCompanion";
import TabShell from "./TabShell";
import Typography from "@mui/material/Typography";

export default function RecordingWorkflowTab() {
  const { user } = useSupabase();
  return <TabShell>
    <Typography component="h1" variant="h5" sx={{ mx: { xs: 1, sm: 2 }, mt: 1.5, mb: 0 }}>Workflows</Typography>
    <RecordingWorkflowCompanion key={user?.id ?? "signed-out"} />
  </TabShell>;
}

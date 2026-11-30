import { Button } from "@mui/material";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

// Per-row Regrade control. While the row is queued or in flight it shows a small
// spinner and "Regrading...", is disabled, and announces the state politely; it
// restores itself when the row settles. Presentation only.
export function RegradeButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <Button
      variant="outlined"
      size="small"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy}
      startIcon={busy ? <LoadingSpinner size={14} /> : undefined}
    >
      {busy ? "Regrading..." : "Regrade"}
    </Button>
  );
}

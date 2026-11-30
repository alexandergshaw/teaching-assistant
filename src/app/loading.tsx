import { LoadingStatus } from "./components/ui/AppLoading";

export default function Loading() {
  return (
    <LoadingStatus layout="block" sx={{
      // Keep instant or prefetched navigations from flashing a loading message.
      "@keyframes revealRouteLoading": { "0%": { opacity: 0 }, "100%": { opacity: 1 } },
      animation: "revealRouteLoading 1ms 120ms both",
    }}>
      Loading Teaching Assistant…
    </LoadingStatus>
  );
}

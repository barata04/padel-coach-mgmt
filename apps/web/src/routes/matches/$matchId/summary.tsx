// The summary became the match detail screen (S3c §3.3); old links still work.
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/matches/$matchId/summary")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/matches/$matchId/details", params, replace: true });
  },
});

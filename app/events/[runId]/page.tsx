import { StatusView } from "./StatusView";

interface PageProps {
  readonly params: Promise<{ runId: string }>;
}

export default async function EventStatusPage({ params }: PageProps) {
  const { runId } = await params;
  return <StatusView runId={runId} />;
}

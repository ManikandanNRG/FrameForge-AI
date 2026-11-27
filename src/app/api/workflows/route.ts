import { apiHandler } from "@/lib/api/handler";
import { requireUserId } from "@/lib/auth/session";
import { listWorkflowModules } from "@/lib/workflows";

export const GET = apiHandler(async () => {
  await requireUserId();
  return { workflows: listWorkflowModules() };
});

import { AGENTS, toAppError } from "@marketmind/core";
import { prisma, type AgentType, type Prisma } from "@marketmind/db";

/**
 * AgentRun rows power the "AI is working…" UI: the client polls the run and shows `progressMsg`
 * ("Researching your business...", "Building your strategy...") instead of an empty screen.
 */
export async function createAgentRun(businessId: string, agent: AgentType, input?: Prisma.InputJsonValue) {
  const info = AGENTS.find((a) => a.key === agent);
  return prisma.agentRun.create({ data: { businessId, agent, input, status: "QUEUED", progressMsg: info?.working.en } });
}

export async function withAgentRun<T>(
  agentRunId: string | undefined,
  fn: (progress: (msg: string) => Promise<void>) => Promise<T>,
  toOutput?: (result: T) => Prisma.InputJsonValue,
): Promise<T> {
  if (!agentRunId) return fn(async () => undefined);
  await prisma.agentRun.update({ where: { id: agentRunId }, data: { status: "RUNNING", startedAt: new Date() } });
  const progress = async (msg: string) => {
    await prisma.agentRun.update({ where: { id: agentRunId }, data: { progressMsg: msg } }).catch(() => undefined);
  };
  try {
    const result = await fn(progress);
    await prisma.agentRun.update({
      where: { id: agentRunId },
      data: { status: "SUCCEEDED", finishedAt: new Date(), output: toOutput ? toOutput(result) : undefined, progressMsg: null },
    });
    return result;
  } catch (err) {
    const e = toAppError(err);
    await prisma.agentRun.update({ where: { id: agentRunId }, data: { status: "FAILED", finishedAt: new Date(), error: `${e.code}: ${e.message}`.slice(0, 1000) } }).catch(() => undefined);
    throw err;
  }
}

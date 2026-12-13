import { prisma } from "@marketmind/db";
import type { Metadata } from "next";
import { getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import { AssistantChat } from "./chat";

export const metadata: Metadata = { title: "AI Assistant" };

export default async function AssistantPage({ searchParams }: PageProps<"/app/assistant">) {
  const ctx = await requireBusiness();
  const sp = await searchParams;
  const t = await getMessages("app", await getLocale());
  const threads = await prisma.chatThread.findMany({ where: { businessId: ctx.business.id, userId: ctx.user.id }, orderBy: { updatedAt: "desc" }, take: 20, select: { id: true, title: true, updatedAt: true } });
  const activeId = typeof sp.thread === "string" ? sp.thread : null;
  const active = activeId ? await prisma.chatThread.findFirst({ where: { id: activeId, businessId: ctx.business.id, userId: ctx.user.id }, include: { messages: { orderBy: { createdAt: "asc" }, take: 100 } } }) : null;
  return (
    <AssistantChat
      key={active?.id ?? "new"}
      t={t.assistant}
      threads={threads.map((x) => ({ id: x.id, title: x.title ?? "…" }))}
      threadId={active?.id ?? null}
      initial={(active?.messages ?? []).filter((m) => m.author !== "SYSTEM").map((m) => ({ id: m.id, author: m.author as "USER" | "AI", body: m.body, actions: ((m.meta as { actions?: ChatAction[] } | null)?.actions ?? []) }))}
      canCreate={ctx.permissions.includes("content.create")}
    />
  );
}

type ChatAction = { type: string; label: string; topic: string; goal: string };

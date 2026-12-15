import { prisma } from "@marketmind/db";
const { produceIdea } = await import("./src/content/just-in-time");
const biz = "cmxnfah8o000upayk8ylx6pjl";
for (const id of ["cmxokr29h001e5eykjwezaigz", "cmxokr2j5001g5eyklwo2rrmw"]) {
  await prisma.contentItem.update({ where: { id }, data: { status: "IDEA", lastError: null } });
  const r = await produceIdea(biz, id).catch((e) => ({ error: (e as Error).message }));
  console.log(id, JSON.stringify(r).slice(0, 200));
}
await new Promise((r) => setTimeout(r, 1000));
process.exit(0);

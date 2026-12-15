import { prisma } from "@marketmind/db";
import { requestChanges } from "./src/content/workflow";
const biz = "cmxnfah8o000upayk8ylx6pjl", id = "cmxokr4jh001w5eykils8oi46";
const owner = await prisma.teamMember.findFirstOrThrow({ where: { businessId: biz, role: "OWNER" as any } });
await requestChanges({ userId: owner.userId, businessId: biz, role: "OWNER" } as any, id, "את התמונה של דף קביעת התור (צילום המסך של הטלפון) תתאים לסלון ציפורניים: שם של סלון ציפורניים ושירותים של ציפורניים במקום מספרה, ותשים אותה בסצנה של ההזמנה 24/7. ובכל הסרטון רק נשים, בלי גברים.");
const t = Date.now();
for (;;) {
  await new Promise((r) => setTimeout(r, 10000));
  const it = await prisma.contentItem.findUnique({ where: { id }, select: { status: true, lastError: true } });
  if (["WAITING_APPROVAL", "FAILED"].includes(it!.status) || Date.now() - t > 20 * 60e3) { console.log(it); break; }
}
process.exit(0);

"use server";

import { requestInstagramAccess } from "@marketmind/services/social/assisted";
import { rateLimit } from "@marketmind/services/rate-limit";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { formAction } from "@/lib/action";
import { businessCtx } from "@/lib/session";

/** The owner asks the platform team to set up their Instagram connection (Meta app still in development mode). */
export const requestInstagramAction = formAction(
  z.object({
    instagram: z.string().trim().min(1).max(60).regex(/^@?[A-Za-z0-9._]{1,30}$/),
    facebook: z.string().trim().min(3).max(200),
    phone: z.string().trim().min(6).max(30).regex(/^[+\d\s()-]+$/),
    note: z.string().trim().max(1000).optional(),
  }),
  async (d) => {
    const ctx = await businessCtx("social.manage");
    await rateLimit("contact", `ig:${ctx.business.id}`);
    await requestInstagramAccess({ businessId: ctx.business.id, userId: ctx.user.id, email: ctx.user.email, ...d });
    revalidatePath("/onboarding");
    revalidatePath("/app/social");
  },
);

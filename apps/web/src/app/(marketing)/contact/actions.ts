"use server";

import { prisma } from "@marketmind/db";
import { alertAdmins } from "@marketmind/services/notifications";
import { rateLimit } from "@marketmind/services/rate-limit";
import { z } from "zod";
import { formAction } from "@/lib/action";
import { clientIp } from "@/lib/request";
import { getMembership } from "@/lib/session";

export const contactAction = formAction(
  z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().email().max(200),
    subject: z.string().trim().min(2).max(150),
    message: z.string().trim().min(10).max(5000),
    website: z.string().max(0).optional(), // honeypot: real users never fill it
  }),
  async (d) => {
    await rateLimit("contact", await clientIp());
    const m = await getMembership();
    const ticket = await prisma.supportTicket.create({
      data: { email: d.email, subject: d.subject, message: `${d.name}\n\n${d.message}`, userId: m?.user.id ?? null, businessId: m?.business?.id ?? null },
    });
    await alertAdmins(`Support: ${d.subject.slice(0, 80)}`, `${d.name} <${d.email}>`, `/admin/support?ticket=${ticket.id}`);
  },
);

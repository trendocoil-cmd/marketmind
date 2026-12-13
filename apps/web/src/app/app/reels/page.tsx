import type { Metadata } from "next";
import { ContentListPage } from "@/components/content/content-list-page";

export const metadata: Metadata = { title: "Reels" };

export default async function ReelsPage({ searchParams }: PageProps<"/app/reels">) {
  return <ContentListPage kind="reels" searchParams={await searchParams} />;
}

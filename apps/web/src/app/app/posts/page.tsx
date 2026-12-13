import type { Metadata } from "next";
import { ContentListPage } from "@/components/content/content-list-page";

export const metadata: Metadata = { title: "Posts" };

export default async function PostsPage({ searchParams }: PageProps<"/app/posts">) {
  return <ContentListPage kind="posts" searchParams={await searchParams} />;
}

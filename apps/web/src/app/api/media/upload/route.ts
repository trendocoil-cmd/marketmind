import { AppError } from "@marketmind/core";
import type { BrandAssetType } from "@marketmind/db";
import { addBrandAsset } from "@marketmind/services/business";
import { saveUpload, withUrls } from "@marketmind/services/media";
import { rateLimit } from "@marketmind/services/rate-limit";
import { NextResponse } from "next/server";
import { friendlyError } from "@/lib/action";
import { businessCtx } from "@/lib/session";

const ASSET_TYPES: BrandAssetType[] = ["LOGO", "PRODUCT_IMAGE", "BUSINESS_IMAGE", "VIDEO", "PREVIOUS_POST"];
// Large videos are streamed into memory here; for production-scale video, switch the client to
// presigned direct-to-bucket uploads (storage().presignUpload) — the API shape stays the same.
export const maxDuration = 300;

/** Multipart upload: `file` (+ optional `assetType`, `tags`). Validates by magic bytes, optimizes images, stores per business. */
export async function POST(request: Request) {
  try {
    const ctx = await businessCtx("media.upload");
    await rateLimit("upload", ctx.business.id);
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("VALIDATION", "Missing file");
    const assetType = form.get("assetType");
    const tags = String(form.get("tags") ?? "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10);
    const media = await saveUpload({
      businessId: ctx.business.id,
      userId: ctx.user.id,
      fileName: file.name.slice(0, 200),
      declaredMime: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
      tags,
    });
    let assetId: string | undefined;
    if (typeof assetType === "string" && ASSET_TYPES.includes(assetType as BrandAssetType)) {
      assetId = (await addBrandAsset(ctx.business.id, media.id, assetType as BrandAssetType)).id;
    }
    const [m] = await withUrls([media]);
    return NextResponse.json({ media: { id: m!.id, kind: m!.kind, fileName: m!.fileName, url: m!.url, thumbUrl: m!.thumbUrl, width: m!.width, height: m!.height }, assetId });
  } catch (e) {
    const { error, code } = await friendlyError(e);
    const status = e instanceof AppError ? e.httpStatus : 500;
    return NextResponse.json({ error, code }, { status: code === "UPLOAD_REJECTED" ? 415 : status });
  }
}

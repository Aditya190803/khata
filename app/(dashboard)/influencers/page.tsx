import { permanentRedirect } from "next/navigation";
import { redirectWithQuery, type RawSearchParams } from "@/lib/redirect";

export const dynamic = "force-dynamic";

export default async function InfluencersRedirect({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  permanentRedirect(redirectWithQuery("/suppliers", await searchParams));
}

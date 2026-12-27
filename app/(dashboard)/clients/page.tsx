import { permanentRedirect } from "next/navigation";
import { redirectWithQuery, type RawSearchParams } from "@/lib/redirect";

export const dynamic = "force-dynamic";

export default async function ClientsRedirect({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  permanentRedirect(redirectWithQuery("/customers", await searchParams));
}

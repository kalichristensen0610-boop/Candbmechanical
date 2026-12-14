import { contactApi } from "@/lib/contact-handler";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return contactApi(request, true);
}

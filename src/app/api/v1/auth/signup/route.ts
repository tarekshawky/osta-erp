import { apiError, corsPreflight } from "@/lib/apiResponse";

export function OPTIONS() {
  return corsPreflight();
}

// Customer registration is closed: the website books without an account (POST /quick-bookings). Existing accounts can still
// sign in to see their earlier orders and invoices.
export async function POST() {
  return apiError("registration_closed", "Accounts are no longer needed. You can book without one.", 410);
}

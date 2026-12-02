// Automatic seeding is intentionally disabled so the store starts empty
// for manual product, customer, supplier, purchase, invoice, and expense entries.
export async function ensureStoreSeeded(): Promise<void> {
  return;
}

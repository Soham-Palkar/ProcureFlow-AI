export const MAX_PORTAL_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface PortalQuotationFormInput {
  totalAmount: string;
  currency: string;
  deliveryDays: string;
  file: { name: string; size: number } | null;
}

export function validatePortalQuotationFile(
  file: { name: string; size: number } | null
): string | null {
  if (!file) {
    return 'Please attach your quotation document (.pdf or .xlsx).';
  }
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.pdf') && !lower.endsWith('.xlsx')) {
    return 'Unsupported file format. Upload a .pdf or .xlsx file.';
  }
  if (file.size <= 0) {
    return 'The selected file is empty.';
  }
  if (file.size > MAX_PORTAL_FILE_SIZE_BYTES) {
    return 'File size must not exceed 10 MB.';
  }
  return null;
}

export function validatePortalQuotationInput(
  input: PortalQuotationFormInput
): string | null {
  const amount = Number(input.totalAmount);
  if (!input.totalAmount.trim() || Number.isNaN(amount) || amount <= 0) {
    return 'Total quoted amount must be greater than zero.';
  }

  const cleanCurrency = input.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(cleanCurrency)) {
    return 'Currency must be a valid 3-letter ISO code (e.g., INR, USD, EUR).';
  }

  const days = Number(input.deliveryDays);
  if (
    input.deliveryDays.trim() === '' ||
    Number.isNaN(days) ||
    !Number.isInteger(days) ||
    days < 0 ||
    days > 3650
  ) {
    return 'Delivery days must be a whole number between 0 and 3650.';
  }

  return validatePortalQuotationFile(input.file);
}

export function computeInvitationProgress(
  invitations: Array<{ status: string }>
): {
  total: number;
  submitted: number;
  viewed: number;
  sent: number;
  failed: number;
  declined: number;
} {
  return invitations.reduce(
    (acc, inv) => {
      acc.total += 1;
      if (inv.status === 'submitted') acc.submitted += 1;
      else if (inv.status === 'viewed') acc.viewed += 1;
      else if (inv.status === 'sent') acc.sent += 1;
      else if (inv.status === 'delivery_failed') acc.failed += 1;
      else if (inv.status === 'declined') acc.declined += 1;
      return acc;
    },
    { total: 0, submitted: 0, viewed: 0, sent: 0, failed: 0, declined: 0 }
  );
}

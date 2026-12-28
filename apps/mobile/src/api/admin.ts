import {
  AdminPayout,
  AdminPayoutsPage,
  PayoutBankDetails,
  Product,
  ProductPage,
  AdminAiReviewItem,
  AdminAiReviewsPage,
  AdminReportItem,
  AdminReportsPage,
  AdminUser,
  AdminUsersPage,
  AiCheck,
  BrandList,
  MessageReport,
  Order,
  OrdersPage,
  type AiReviewDecision,
  type CancelOrderInput,
  type DecidePayoutInput,
  type PayoutStatus,
  type ProductInput,
  type ProductPatch,
  type OrderStatus,
  type PaymentStatus,
  type ReportStatus,
  type ResolveReportInput,
  type SetOrderStatusInput,
  type UserRole,
} from '@solecheck/contracts';
import { UPLOAD_TIMEOUT_MS } from '../media/upload';
import { requestJson } from './client';

/** Admin operations of docs/api.yaml; the server checks the role with every request. */
export function fetchAiReviews(token: string, cursor: string | null): Promise<AdminAiReviewsPage> {
  const query = cursor === null ? '' : `?${new URLSearchParams({ cursor }).toString()}`;
  return requestJson(`/admin/ai-reviews${query}`, AdminAiReviewsPage, { token });
}

export function fetchAiReview(token: string, aiCheckId: string): Promise<AdminAiReviewItem> {
  return requestJson(`/admin/ai-reviews/${encodeURIComponent(aiCheckId)}`, AdminAiReviewItem, { token });
}

/** `idempotencyKey` stays the same when the same decision is sent again. */
export function decideAiReview(
  token: string,
  aiCheckId: string,
  decision: AiReviewDecision,
  idempotencyKey: string,
): Promise<AiCheck> {
  return requestJson(`/admin/ai-reviews/${encodeURIComponent(aiCheckId)}/decision`, AiCheck, {
    method: 'POST',
    token,
    body: decision,
    headers: { 'idempotency-key': idempotencyKey },
  });
}

/** The open ones alone come as a queue; the closed ones the newest first. */
export function fetchReports(
  token: string,
  statuses: readonly ReportStatus[],
  cursor: string | null,
): Promise<AdminReportsPage> {
  const params = new URLSearchParams();
  for (const status of statuses) params.append('status', status);
  if (cursor !== null) params.append('cursor', cursor);
  return requestJson(`/admin/reports?${params.toString()}`, AdminReportsPage, { token });
}

export function fetchReport(token: string, reportId: string): Promise<AdminReportItem> {
  return requestJson(`/admin/reports/${encodeURIComponent(reportId)}`, AdminReportItem, { token });
}

/** Sending the same decision again returns what it has done. */
export function resolveReport(
  token: string,
  reportId: string,
  body: ResolveReportInput,
): Promise<MessageReport> {
  return requestJson(`/admin/reports/${encodeURIComponent(reportId)}/resolve`, MessageReport, {
    method: 'POST',
    token,
    body,
  });
}

export type OrdersFilter = { paymentStatus: PaymentStatus; statuses: readonly OrderStatus[] };

export function fetchAllOrders(
  token: string,
  { paymentStatus, statuses }: OrdersFilter,
  cursor: string | null,
): Promise<OrdersPage> {
  const params = new URLSearchParams({ paymentStatus });
  for (const status of statuses) params.append('status', status);
  if (cursor !== null) params.append('cursor', cursor);
  return requestJson(`/admin/orders?${params.toString()}`, OrdersPage, { token });
}

const orderPath = (id: string) => `/admin/orders/${encodeURIComponent(id)}`;

export function fetchAnyOrder(token: string, id: string): Promise<Order> {
  return requestJson(orderPath(id), Order, { token });
}

/** `key` stays the same when the same decision is sent again. */
export function setOrderStatus(
  token: string,
  id: string,
  key: string,
  body: SetOrderStatusInput,
): Promise<Order> {
  return requestJson(`${orderPath(id)}/status`, Order, {
    method: 'POST',
    token,
    body,
    headers: { 'idempotency-key': key },
  });
}

/** The server waits for Stripe, up to twice; giving up sooner would leave its answer unheard. */
const REFUND_TIMEOUT_MS = 40_000;

export function cancelOrder(token: string, id: string, key: string, body: CancelOrderInput): Promise<Order> {
  return requestJson(`${orderPath(id)}/cancel`, Order, {
    method: 'POST',
    token,
    body,
    headers: { 'idempotency-key': key },
    timeoutMs: REFUND_TIMEOUT_MS,
  });
}

export function fetchPayouts(
  token: string,
  status: PayoutStatus,
  cursor: string | null,
): Promise<AdminPayoutsPage> {
  const params = new URLSearchParams({ status, ...(cursor === null ? {} : { cursor }) });
  return requestJson(`/admin/payouts?${params.toString()}`, AdminPayoutsPage, { token });
}

const payoutPath = (id: string) => `/admin/payouts/${encodeURIComponent(id)}`;

export function fetchAnyPayout(token: string, id: string): Promise<AdminPayout> {
  return requestJson(payoutPath(id), AdminPayout, { token });
}

/** The whole account number. The server writes down who has asked; do not keep the answer anywhere. */
export function fetchBankDetails(token: string, id: string): Promise<PayoutBankDetails> {
  return requestJson(`${payoutPath(id)}/bank-details`, PayoutBankDetails, { token });
}

export function decidePayout(
  token: string,
  id: string,
  key: string,
  body: DecidePayoutInput,
): Promise<AdminPayout> {
  return requestJson(`${payoutPath(id)}/decision`, AdminPayout, {
    method: 'POST',
    token,
    body,
    headers: { 'idempotency-key': key },
  });
}

export type UsersFilter = { q: string; onlyAdmins: boolean };

/** Customers are searched for; without a search there are only the administrators. */
export function fetchUsers(
  token: string,
  { q, onlyAdmins }: UsersFilter,
  cursor: string | null,
): Promise<AdminUsersPage> {
  const params = new URLSearchParams({
    ...(q === '' ? {} : { q }),
    ...(onlyAdmins ? { role: 'admin' } : {}),
    ...(cursor === null ? {} : { cursor }),
  });
  return requestJson(`/admin/users?${params.toString()}`, AdminUsersPage, { token });
}

const userPath = (id: string) => `/admin/users/${encodeURIComponent(id)}`;

export function fetchUser(token: string, id: string): Promise<AdminUser> {
  return requestJson(userPath(id), AdminUser, { token });
}

export function setUserRole(token: string, id: string, role: UserRole): Promise<AdminUser> {
  return requestJson(`${userPath(id)}/role`, AdminUser, { method: 'PUT', token, body: { role } });
}

export type ProductsFilter = { q: string; brand: string | null; includeArchived: boolean };

/** The catalogue as administrators see it, archived models included when asked for. */
export function fetchProducts(
  token: string,
  { q, brand, includeArchived }: ProductsFilter,
  cursor: string | null,
): Promise<ProductPage> {
  const params = new URLSearchParams({
    ...(q === '' ? {} : { q }),
    ...(brand === null ? {} : { brand }),
    ...(includeArchived ? { includeArchived: 'true' } : {}),
    ...(cursor === null ? {} : { cursor }),
  });
  return requestJson(`/products?${params.toString()}`, ProductPage, { token });
}

export function fetchBrands(token: string): Promise<BrandList> {
  return requestJson('/admin/brands', BrandList, { token });
}

export function fetchProduct(token: string, id: string): Promise<Product> {
  return requestJson(`/products/${encodeURIComponent(id)}`, Product, { token });
}

export function createProduct(token: string, body: ProductInput): Promise<Product> {
  return requestJson('/admin/products', Product, { method: 'POST', token, body });
}

const productPath = (id: string) => `/admin/products/${encodeURIComponent(id)}`;

export function updateProduct(token: string, id: string, body: ProductPatch): Promise<Product> {
  return requestJson(productPath(id), Product, { method: 'PATCH', token, body });
}

export function uploadProductImage(token: string, id: string, form: FormData): Promise<Product> {
  return requestJson(`${productPath(id)}/image`, Product, {
    method: 'PUT',
    token,
    body: form,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
}

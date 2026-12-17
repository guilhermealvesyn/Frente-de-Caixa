import {
  Brand,
  CartItem,
  CashClosing,
  CashClosingDetail,
  CashMovement,
  CashMovementAudit,
  CashMovementType,
  CashRegister,
  ClosingTotals,
  CompletedSaleReceipt,
  DEFAULT_PAYMENT_METHODS,
  FIELD_LIMITS,
  LocalTimestamp,
  MonthlyExportReport,
  NO_BRAND_LABEL,
  PaymentMethod,
  Product,
  ProductSalesSummary,
  Sale,
  SaleItem,
} from '../types/pos';
import {
  buildProductSalesSummary,
  evaluateCashDifference,
} from '../utils/closingCalculations';
import {
  generateFirestoreId,
  getBrasiliaDateTime,
  roundCurrency,
} from '../utils/formatters';

const STORAGE_PREFIX = 'frente_caixa_local_v1';
const STORAGE_KEYS = {
  PAYMENT_METHODS: `${STORAGE_PREFIX}:paymentMethods`,
  BRANDS: `${STORAGE_PREFIX}:brands`,
  PRODUCTS: `${STORAGE_PREFIX}:products`,
  CASH_REGISTERS: `${STORAGE_PREFIX}:cashRegisters`,
  ACTIVE_REGISTER_ID: `${STORAGE_PREFIX}:activeRegisterId`,
  SALES: `${STORAGE_PREFIX}:sales`,
  SALE_ITEMS: `${STORAGE_PREFIX}:saleItems`,
  CASH_MOVEMENTS: `${STORAGE_PREFIX}:cashMovements`,
  CASH_MOVEMENT_AUDITS: `${STORAGE_PREFIX}:cashMovementAudits`,
  CASH_CLOSINGS: `${STORAGE_PREFIX}:cashClosings`,
  CLOSING_PRODUCT_SUMMARIES: `${STORAGE_PREFIX}:closingProductSummaries`,
} as const;

type StoredTimestamp = {
  seconds: number;
  nanoseconds: number;
  ms: number;
};

type Listener = () => void;
const listenersByKey = new Map<string, Set<Listener>>();

function subscribeStorageKey(key: string, listener: Listener): () => void {
  let set = listenersByKey.get(key);
  if (!set) {
    set = new Set();
    listenersByKey.set(key, set);
  }
  set.add(listener);
  listener();
  return () => {
    set?.delete(listener);
  };
}

function notifyStorageKey(key: string): void {
  const set = listenersByKey.get(key);
  if (!set) return;
  set.forEach((fn) => fn());
}

function createNowTimestamp(): StoredTimestamp {
  const ms = Date.now();
  return {
    seconds: Math.floor(ms / 1000),
    nanoseconds: (ms % 1000) * 1_000_000,
    ms,
  };
}

function hydrateTimestamp(raw: unknown): LocalTimestamp | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<StoredTimestamp>;
  const ms =
    typeof obj.ms === 'number'
      ? obj.ms
      : typeof obj.seconds === 'number'
        ? obj.seconds * 1000
        : Date.now();
  return {
    seconds: typeof obj.seconds === 'number' ? obj.seconds : Math.floor(ms / 1000),
    nanoseconds: typeof obj.nanoseconds === 'number' ? obj.nanoseconds : 0,
    toMillis: () => ms,
  };
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    notifyStorageKey(key);
  } catch {
    throw new Error(
      'Espaço de armazenamento local insuficiente no dispositivo para salvar novos registros.'
    );
  }
}

function sanitizeId(id: string): string {
  const trimmed = id.trim();
  if (
    !trimmed ||
    trimmed.length > FIELD_LIMITS.ID_MAX ||
    !FIELD_LIMITS.ID_PATTERN.test(trimmed)
  ) {
    throw new Error('Identificador inválido para operação local.');
  }
  return trimmed;
}

type StoredBrand = Omit<Brand, 'createdAt' | 'updatedAt'> & {
  createdAt?: StoredTimestamp;
  updatedAt?: StoredTimestamp;
};

type StoredProduct = Omit<Product, 'createdAt' | 'updatedAt'> & {
  createdAt?: StoredTimestamp;
  updatedAt?: StoredTimestamp;
};

type StoredPaymentMethod = Omit<PaymentMethod, 'createdAt'> & {
  createdAt?: StoredTimestamp;
};

type StoredCashRegister = Omit<CashRegister, 'openedAt' | 'updatedAt' | 'closedAt'> & {
  openedAt?: StoredTimestamp;
  updatedAt?: StoredTimestamp;
  closedAt?: StoredTimestamp;
};

type StoredSale = Omit<Sale, 'createdAt'> & {
  createdAt?: StoredTimestamp;
};

type StoredSaleItem = Omit<SaleItem, 'createdAt'> & {
  createdAt?: StoredTimestamp;
};

type StoredCashMovement = Omit<CashMovement, 'createdAt'> & {
  createdAt?: StoredTimestamp;
};

type StoredCashMovementAudit = Omit<CashMovementAudit, 'createdAt'> & {
  createdAt?: StoredTimestamp;
};

type StoredCashClosing = Omit<CashClosing, 'createdAt'> & {
  createdAt?: StoredTimestamp;
};

function toBrand(raw: StoredBrand): Brand {
  return {
    ...raw,
    createdAt: hydrateTimestamp(raw.createdAt),
    updatedAt: hydrateTimestamp(raw.updatedAt),
  };
}

function toProduct(raw: StoredProduct): Product {
  return {
    ...raw,
    createdAt: hydrateTimestamp(raw.createdAt),
    updatedAt: hydrateTimestamp(raw.updatedAt),
  };
}

function toPaymentMethod(raw: StoredPaymentMethod): PaymentMethod {
  return {
    ...raw,
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

function toCashRegister(raw: StoredCashRegister): CashRegister {
  return {
    ...raw,
    openedAt: hydrateTimestamp(raw.openedAt),
    updatedAt: hydrateTimestamp(raw.updatedAt),
    closedAt: hydrateTimestamp(raw.closedAt),
  };
}

function toSale(raw: StoredSale): Sale {
  return {
    ...raw,
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

function toSaleItem(raw: StoredSaleItem): SaleItem {
  return {
    ...raw,
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

function toCashMovement(raw: StoredCashMovement): CashMovement {
  return {
    ...raw,
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

function toCashMovementAudit(raw: StoredCashMovementAudit): CashMovementAudit {
  return {
    ...raw,
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

function toCashClosing(raw: StoredCashClosing): CashClosing {
  return {
    ...raw,
    createdAt: hydrateTimestamp(raw.createdAt),
  };
}

export async function ensurePaymentMethods(uid: string): Promise<PaymentMethod[]> {
  const safeUid = sanitizeId(uid);
  const existing = readJson<StoredPaymentMethod[]>(STORAGE_KEYS.PAYMENT_METHODS, []);
  const existingCodes = new Set(existing.map((pm) => pm.code));
  const missing = DEFAULT_PAYMENT_METHODS.filter(
    (spec) => !existingCodes.has(spec.code)
  );

  if (missing.length > 0) {
    const now = createNowTimestamp();
    const added: StoredPaymentMethod[] = missing.map((spec) => ({
      id: sanitizeId(`pm_${safeUid}_${spec.code}`),
      ownerId: safeUid,
      name: spec.name,
      code: spec.code,
      sortOrder: spec.sortOrder,
      active: true,
      createdAt: now,
    }));
    const updated = [...existing, ...added].sort((a, b) => a.sortOrder - b.sortOrder);
    writeJson(STORAGE_KEYS.PAYMENT_METHODS, updated);
    return updated.map(toPaymentMethod);
  }

  return existing
    .map(toPaymentMethod)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function fetchOpenCashRegister(_uid: string): Promise<CashRegister | null> {
  const activeId = readJson<string | null>(STORAGE_KEYS.ACTIVE_REGISTER_ID, null);
  if (!activeId) return null;

  const registers = readJson<StoredCashRegister[]>(STORAGE_KEYS.CASH_REGISTERS, []);
  const found = registers.find((r) => r.id === activeId);
  if (!found || found.status !== 'open') {
    writeJson(STORAGE_KEYS.ACTIVE_REGISTER_ID, null);
    return null;
  }

  return toCashRegister(found);
}

export async function openCashRegister(
  uid: string,
  input: {
    initialBalance: number;
    responsibleName: string;
    notes: string;
  }
): Promise<CashRegister> {
  const safeUid = sanitizeId(uid);
  const responsibleName = input.responsibleName
    .trim()
    .slice(0, FIELD_LIMITS.RESPONSIBLE_MAX);
  const notes = input.notes.trim().slice(0, FIELD_LIMITS.NOTES_MAX);
  const initialBalance = roundCurrency(input.initialBalance);

  if (responsibleName.length < FIELD_LIMITS.RESPONSIBLE_MIN) {
    throw new Error(
      'Informe o nome do responsável pelo caixa (mínimo 2 caracteres).'
    );
  }
  if (
    !Number.isFinite(initialBalance) ||
    initialBalance < 0 ||
    initialBalance > FIELD_LIMITS.INITIAL_BALANCE_MAX
  ) {
    throw new Error(
      'O valor inicial do caixa deve ser igual ou maior que R$ 0,00.'
    );
  }

  const existingOpen = await fetchOpenCashRegister(safeUid);
  if (existingOpen) {
    throw new Error(
      'Já existe um caixa aberto no momento. Não é possível abrir um segundo caixa.'
    );
  }

  const cashRegisterId = sanitizeId(generateFirestoreId('reg'));
  const openedAtFormatted = getBrasiliaDateTime().fullStr;
  const now = createNowTimestamp();

  const newRegister: StoredCashRegister = {
    id: cashRegisterId,
    ownerId: safeUid,
    responsibleName,
    initialBalance,
    notes,
    status: 'open',
    openedAtFormatted,
    openedAt: now,
    updatedAt: now,
  };

  const registers = readJson<StoredCashRegister[]>(STORAGE_KEYS.CASH_REGISTERS, []);
  writeJson(STORAGE_KEYS.CASH_REGISTERS, [...registers, newRegister]);
  writeJson(STORAGE_KEYS.ACTIVE_REGISTER_ID, cashRegisterId);

  return toCashRegister(newRegister);
}

function sortByCustomOrder<T extends { name: string; sortOrder?: number }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const orderA =
      typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder)
        ? a.sortOrder
        : Number.MAX_SAFE_INTEGER;
    const orderB =
      typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder)
        ? b.sortOrder
        : Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

function getNextSortOrder<T extends { sortOrder?: number }>(
  items: T[]
): number | undefined {
  let maxOrder = -1;
  let hasCustomOrder = false;
  for (const item of items) {
    if (typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder)) {
      hasCustomOrder = true;
      if (item.sortOrder > maxOrder) {
        maxOrder = item.sortOrder;
      }
    }
  }
  return hasCustomOrder ? maxOrder + 1 : undefined;
}

export function subscribeBrands(
  _uid: string,
  onData: (brands: Brand[]) => void
): () => void {
  return subscribeStorageKey(STORAGE_KEYS.BRANDS, () => {
    const list = sortByCustomOrder(
      readJson<StoredBrand[]>(STORAGE_KEYS.BRANDS, []).map(toBrand)
    );
    onData(list);
  });
}

export function subscribeProducts(
  _uid: string,
  onData: (products: Product[]) => void
): () => void {
  return subscribeStorageKey(STORAGE_KEYS.PRODUCTS, () => {
    const list = sortByCustomOrder(
      readJson<StoredProduct[]>(STORAGE_KEYS.PRODUCTS, []).map(toProduct)
    );
    onData(list);
  });
}

export function subscribeRegisterSales(
  _uid: string,
  cashRegisterId: string,
  onData: (sales: Sale[]) => void
): () => void {
  const safeRegId = sanitizeId(cashRegisterId);
  return subscribeStorageKey(STORAGE_KEYS.SALES, () => {
    const list = readJson<StoredSale[]>(STORAGE_KEYS.SALES, [])
      .filter((s) => s.cashRegisterId === safeRegId)
      .map(toSale)
      .sort((a, b) => {
        const timeA = a.createdAt?.toMillis() ?? 0;
        const timeB = b.createdAt?.toMillis() ?? 0;
        if (timeA !== timeB) return timeA - timeB;
        return a.saleTimeBrasilia.localeCompare(b.saleTimeBrasilia);
      });
    onData(list);
  });
}

export async function fetchSaleItemsForSales(
  _uid: string,
  saleIds: string[],
  cached: Record<string, SaleItem[]>
): Promise<Record<string, SaleItem[]>> {
  const missingIds = saleIds.filter((id) => !cached[id]);
  if (missingIds.length === 0) {
    return cached;
  }

  const allItems = readJson<Record<string, StoredSaleItem[]>>(
    STORAGE_KEYS.SALE_ITEMS,
    {}
  );
  const nextMap: Record<string, SaleItem[]> = { ...cached };
  for (const saleId of missingIds) {
    const items = (allItems[saleId] || []).map(toSaleItem);
    if (items.length > 0) {
      nextMap[saleId] = items;
    }
  }
  return nextMap;
}

export function subscribeCashMovements(
  _uid: string,
  cashRegisterId: string,
  onData: (movements: CashMovement[]) => void
): () => void {
  const safeRegId = sanitizeId(cashRegisterId);
  return subscribeStorageKey(STORAGE_KEYS.CASH_MOVEMENTS, () => {
    const list = readJson<StoredCashMovement[]>(STORAGE_KEYS.CASH_MOVEMENTS, [])
      .filter((m) => m.cashRegisterId === safeRegId)
      .map(toCashMovement)
      .sort((a, b) => {
        const timeA = a.createdAt?.toMillis() ?? 0;
        const timeB = b.createdAt?.toMillis() ?? 0;
        return timeA - timeB;
      });
    onData(list);
  });
}

export function subscribeCashMovementAudits(
  _uid: string,
  cashRegisterId: string,
  onData: (audits: CashMovementAudit[]) => void
): () => void {
  const safeRegId = sanitizeId(cashRegisterId);
  return subscribeStorageKey(STORAGE_KEYS.CASH_MOVEMENT_AUDITS, () => {
    const list = readJson<StoredCashMovementAudit[]>(
      STORAGE_KEYS.CASH_MOVEMENT_AUDITS,
      []
    )
      .filter((a) => a.cashRegisterId === safeRegId)
      .map(toCashMovementAudit)
      .sort((a, b) => {
        const timeA = a.createdAt?.toMillis() ?? 0;
        const timeB = b.createdAt?.toMillis() ?? 0;
        return timeB - timeA;
      });
    onData(list);
  });
}

export async function createCashMovement(
  uid: string,
  cashRegister: CashRegister,
  input: {
    type: CashMovementType;
    amount: number;
    reason: string;
  }
): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeRegId = sanitizeId(cashRegister.id);
  if (cashRegister.status !== 'open') {
    throw new Error('O caixa já está encerrado e não aceita novas movimentações.');
  }

  const amount = roundCurrency(input.amount);
  const reason = input.reason.trim().slice(0, FIELD_LIMITS.MOVEMENT_REASON_MAX);
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > FIELD_LIMITS.MOVEMENT_AMOUNT_MAX
  ) {
    throw new Error(
      'Informe um valor válido maior que R$ 0,00 para a movimentação.'
    );
  }
  if (!reason) {
    throw new Error('Informe o motivo ou descrição da movimentação.');
  }

  const { dateStr, timeStr, fullStr } = getBrasiliaDateTime(new Date());
  const movementId = sanitizeId(generateFirestoreId('mov'));
  const auditId = sanitizeId(generateFirestoreId('aud'));
  const now = createNowTimestamp();

  const newMovement: StoredCashMovement = {
    id: movementId,
    ownerId: safeUid,
    cashRegisterId: safeRegId,
    type: input.type,
    amount,
    reason,
    dateBrasilia: dateStr,
    timeBrasilia: timeStr,
    createdAt: now,
  };

  const newAudit: StoredCashMovementAudit = {
    id: auditId,
    ownerId: safeUid,
    cashRegisterId: safeRegId,
    movementId,
    action: 'create',
    movementType: input.type,
    amount,
    reason,
    performedAtBrasilia: fullStr,
    createdAt: now,
  };

  const movements = readJson<StoredCashMovement[]>(STORAGE_KEYS.CASH_MOVEMENTS, []);
  const audits = readJson<StoredCashMovementAudit[]>(
    STORAGE_KEYS.CASH_MOVEMENT_AUDITS,
    []
  );

  writeJson(STORAGE_KEYS.CASH_MOVEMENTS, [...movements, newMovement]);
  writeJson(STORAGE_KEYS.CASH_MOVEMENT_AUDITS, [...audits, newAudit]);
}

export async function deleteCashMovement(
  uid: string,
  cashRegister: CashRegister,
  movement: CashMovement,
  auditReason: string
): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeRegId = sanitizeId(cashRegister.id);
  const safeMovId = sanitizeId(movement.id);

  if (cashRegister.status !== 'open') {
    throw new Error(
      'O caixa já está encerrado e não permite alterações operacionais.'
    );
  }

  const { fullStr } = getBrasiliaDateTime(new Date());
  const auditId = sanitizeId(generateFirestoreId('aud'));
  const cleanAuditReason = (
    auditReason.trim() || `Exclusão: ${movement.reason}`
  ).slice(0, 250);
  const now = createNowTimestamp();

  const movements = readJson<StoredCashMovement[]>(STORAGE_KEYS.CASH_MOVEMENTS, []);
  const nextMovements = movements.filter((m) => m.id !== safeMovId);

  const newAudit: StoredCashMovementAudit = {
    id: auditId,
    ownerId: safeUid,
    cashRegisterId: safeRegId,
    movementId: safeMovId,
    action: 'delete',
    movementType: movement.type,
    amount: roundCurrency(movement.amount),
    reason: cleanAuditReason,
    performedAtBrasilia: fullStr,
    createdAt: now,
  };

  const audits = readJson<StoredCashMovementAudit[]>(
    STORAGE_KEYS.CASH_MOVEMENT_AUDITS,
    []
  );

  writeJson(STORAGE_KEYS.CASH_MOVEMENTS, nextMovements);
  writeJson(STORAGE_KEYS.CASH_MOVEMENT_AUDITS, [...audits, newAudit]);
}

export async function closeCashRegister(
  uid: string,
  cashRegister: CashRegister,
  totals: ClosingTotals,
  productSummaries: ProductSalesSummary[],
  countedCashBalance: number,
  differenceNotes: string
): Promise<CashClosing> {
  const safeUid = sanitizeId(uid);
  const safeRegId = sanitizeId(cashRegister.id);

  if (cashRegister.status !== 'open') {
    throw new Error('Este caixa já foi encerrado.');
  }

  const counted = roundCurrency(countedCashBalance);
  if (
    !Number.isFinite(counted) ||
    counted < 0 ||
    counted > FIELD_LIMITS.INITIAL_BALANCE_MAX * 10
  ) {
    throw new Error(
      'Informe um valor válido para o dinheiro contado no caixa.'
    );
  }

  const { differenceAmount, differenceStatus } = evaluateCashDifference(
    counted,
    totals.expectedCashBalance
  );
  const cleanNotes = differenceNotes
    .trim()
    .slice(0, FIELD_LIMITS.DIFFERENCE_NOTES_MAX);
  const { dateStr, timeStr, fullStr } = getBrasiliaDateTime(new Date());
  const closingId = sanitizeId(`closing_${safeRegId}`);
  const auditId = sanitizeId(generateFirestoreId('aud'));
  const now = createNowTimestamp();

  const registers = readJson<StoredCashRegister[]>(STORAGE_KEYS.CASH_REGISTERS, []);
  const updatedRegisters = registers.map((r) =>
    r.id === safeRegId
      ? {
          ...r,
          status: 'closed' as const,
          closedAt: now,
          updatedAt: now,
        }
      : r
  );

  const closingPayload: StoredCashClosing = {
    id: closingId,
    ownerId: safeUid,
    cashRegisterId: safeRegId,
    responsibleName: cashRegister.responsibleName.slice(
      0,
      FIELD_LIMITS.RESPONSIBLE_MAX
    ),
    openedAtFormatted: cashRegister.openedAtFormatted,
    closingDateBrasilia: dateStr,
    closingTimeBrasilia: timeStr,
    initialBalance: roundCurrency(totals.initialBalance),
    cashSalesTotal: roundCurrency(totals.cashSalesTotal),
    pixSalesTotal: roundCurrency(totals.pixSalesTotal),
    debitSalesTotal: roundCurrency(totals.debitSalesTotal),
    creditSalesTotal: roundCurrency(totals.creditSalesTotal),
    checkSalesTotal: roundCurrency(totals.checkSalesTotal),
    billedSalesTotal: roundCurrency(totals.billedSalesTotal),
    voucherSalesCount: Math.round(totals.voucherSalesCount),
    voucherSalesTotal: roundCurrency(totals.voucherSalesTotal),
    bonusSalesCount: Math.round(totals.bonusSalesCount),
    bonusSalesTotal: roundCurrency(totals.bonusSalesTotal),
    totalSalesCount: Math.round(totals.totalSalesCount),
    totalSalesRevenue: roundCurrency(totals.totalSalesRevenue),
    totalEntries: roundCurrency(totals.totalEntries),
    totalWithdrawals: roundCurrency(totals.totalWithdrawals),
    expectedCashBalance: roundCurrency(totals.expectedCashBalance),
    countedCashBalance: counted,
    differenceAmount,
    differenceStatus,
    differenceNotes: cleanNotes,
    totalFinancialMovements: roundCurrency(totals.totalFinancialMovements),
    createdAt: now,
  };

  const closings = readJson<StoredCashClosing[]>(STORAGE_KEYS.CASH_CLOSINGS, []);
  const allSummaries = readJson<Record<string, ProductSalesSummary[]>>(
    STORAGE_KEYS.CLOSING_PRODUCT_SUMMARIES,
    {}
  );

  const sanitizedSummaries: ProductSalesSummary[] = productSummaries.map((s) => ({
    productId: sanitizeId(s.productId),
    productName: s.productName.slice(0, FIELD_LIMITS.PRODUCT_NAME_MAX),
    brandName: (s.brandName || NO_BRAND_LABEL).slice(
      0,
      FIELD_LIMITS.BRAND_NAME_MAX
    ),
    referenceUnitPrice: roundCurrency(s.referenceUnitPrice),
    hasVariablePrice: s.hasVariablePrice,
    totalQuantity: Math.round(s.totalQuantity),
    totalAmount: roundCurrency(s.totalAmount),
  }));

  const newAudit: StoredCashMovementAudit = {
    id: auditId,
    ownerId: safeUid,
    cashRegisterId: safeRegId,
    movementId: closingId,
    action: 'close_register',
    movementType: 'closing',
    amount: counted,
    reason: `Fechamento de caixa (${differenceStatus})${cleanNotes ? `: ${cleanNotes}` : ''}`.slice(
      0,
      250
    ),
    performedAtBrasilia: fullStr,
    createdAt: now,
  };
  const audits = readJson<StoredCashMovementAudit[]>(
    STORAGE_KEYS.CASH_MOVEMENT_AUDITS,
    []
  );

  writeJson(STORAGE_KEYS.CASH_REGISTERS, updatedRegisters);
  writeJson(STORAGE_KEYS.ACTIVE_REGISTER_ID, null);
  writeJson(STORAGE_KEYS.CASH_CLOSINGS, [...closings, closingPayload]);
  writeJson(STORAGE_KEYS.CLOSING_PRODUCT_SUMMARIES, {
    ...allSummaries,
    [closingId]: sanitizedSummaries,
  });
  writeJson(STORAGE_KEYS.CASH_MOVEMENT_AUDITS, [...audits, newAudit]);

  return toCashClosing(closingPayload);
}

function toSortableClosingDateKey(dateBr: string, timeBr: string): string {
  const [dd = '00', mm = '00', yyyy = '0000'] = (dateBr || '').split('/');
  return `${yyyy}${mm}${dd}_${timeBr || '00:00:00'}`;
}

export async function fetchCashClosings(_uid: string): Promise<CashClosing[]> {
  const list = readJson<StoredCashClosing[]>(STORAGE_KEYS.CASH_CLOSINGS, []);
  return list
    .map(toCashClosing)
    .sort((a, b) => {
      const keyA = toSortableClosingDateKey(
        a.closingDateBrasilia,
        a.closingTimeBrasilia
      );
      const keyB = toSortableClosingDateKey(
        b.closingDateBrasilia,
        b.closingTimeBrasilia
      );
      if (keyA !== keyB) {
        return keyB.localeCompare(keyA);
      }
      return (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0);
    });
}

export async function fetchClosingDetail(
  uid: string,
  closing: CashClosing
): Promise<CashClosingDetail> {
  const safeClosingId = sanitizeId(closing.id);
  const safeRegId = sanitizeId(closing.cashRegisterId);

  const allSummaries = readJson<Record<string, ProductSalesSummary[]>>(
    STORAGE_KEYS.CLOSING_PRODUCT_SUMMARIES,
    {}
  );
  const productSummaries = (allSummaries[safeClosingId] || [])
    .slice()
    .sort((a, b) => {
      if (b.totalQuantity !== a.totalQuantity) {
        return b.totalQuantity - a.totalQuantity;
      }
      return a.productName.localeCompare(b.productName, 'pt-BR');
    });

  const sales = readJson<StoredSale[]>(STORAGE_KEYS.SALES, [])
    .filter((s) => s.cashRegisterId === safeRegId)
    .map(toSale)
    .sort((a, b) => {
      const timeA = a.createdAt?.toMillis() ?? 0;
      const timeB = b.createdAt?.toMillis() ?? 0;
      if (timeA !== timeB) return timeA - timeB;
      return a.saleTimeBrasilia.localeCompare(b.saleTimeBrasilia);
    });

  const movements = readJson<StoredCashMovement[]>(STORAGE_KEYS.CASH_MOVEMENTS, [])
    .filter((m) => m.cashRegisterId === safeRegId)
    .map(toCashMovement)
    .sort((a, b) => {
      const timeA = a.createdAt?.toMillis() ?? 0;
      const timeB = b.createdAt?.toMillis() ?? 0;
      return timeA - timeB;
    });

  const audits = readJson<StoredCashMovementAudit[]>(
    STORAGE_KEYS.CASH_MOVEMENT_AUDITS,
    []
  )
    .filter((a) => a.cashRegisterId === safeRegId)
    .map(toCashMovementAudit)
    .sort((a, b) => {
      const timeA = a.createdAt?.toMillis() ?? 0;
      const timeB = b.createdAt?.toMillis() ?? 0;
      return timeB - timeA;
    });

  const saleItemsBySaleId =
    sales.length > 0
      ? await fetchSaleItemsForSales(
          uid,
          sales.map((s) => s.id),
          {}
        )
      : {};

  return {
    closing,
    sales,
    saleItemsBySaleId,
    movements,
    audits,
    productSummaries,
  };
}

const MONTH_NAMES_PT_BR = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export function formatMonthIsoLabel(monthIso: string): string {
  const [yyyy = '', mm = ''] = (monthIso || '').split('-');
  const monthIdx = Number(mm) - 1;
  if (!yyyy || monthIdx < 0 || monthIdx > 11) {
    return monthIso;
  }
  return `${MONTH_NAMES_PT_BR[monthIdx]} de ${yyyy}`;
}

export async function fetchMonthlyExportReport(
  uid: string,
  monthIso: string
): Promise<MonthlyExportReport> {
  const [yyyy = '', mm = ''] = (monthIso || '').split('-');
  if (!/^\d{4}$/.test(yyyy) || !/^\d{2}$/.test(mm)) {
    throw new Error('Mês de referência inválido para geração do relatório.');
  }
  const monthSuffix = `/${mm}/${yyyy}`;

  const allSales = readJson<StoredSale[]>(STORAGE_KEYS.SALES, []).map(toSale);
  const allMovements = readJson<StoredCashMovement[]>(
    STORAGE_KEYS.CASH_MOVEMENTS,
    []
  ).map(toCashMovement);
  const allClosings = readJson<StoredCashClosing[]>(
    STORAGE_KEYS.CASH_CLOSINGS,
    []
  ).map(toCashClosing);

  const monthSales = allSales.filter((s) =>
    (s.saleDateBrasilia || '').endsWith(monthSuffix)
  );
  const monthMovements = allMovements.filter((m) =>
    (m.dateBrasilia || '').endsWith(monthSuffix)
  );
  const monthClosings = allClosings.filter((c) =>
    (c.closingDateBrasilia || '').endsWith(monthSuffix)
  );

  let cashSalesTotal = 0;
  let pixSalesTotal = 0;
  let debitSalesTotal = 0;
  let creditSalesTotal = 0;
  let checkSalesTotal = 0;
  let billedSalesTotal = 0;
  let voucherSalesCount = 0;
  let voucherItemsCount = 0;
  let bonusSalesCount = 0;
  let bonusSalesTotal = 0;

  for (const sale of monthSales) {
    switch (sale.paymentMethodName) {
      case 'Dinheiro':
        cashSalesTotal = roundCurrency(cashSalesTotal + sale.totalAmount);
        break;
      case 'Pix':
        pixSalesTotal = roundCurrency(pixSalesTotal + sale.totalAmount);
        break;
      case 'Débito':
        debitSalesTotal = roundCurrency(debitSalesTotal + sale.totalAmount);
        break;
      case 'Crédito':
        creditSalesTotal = roundCurrency(creditSalesTotal + sale.totalAmount);
        break;
      case 'Cheque':
        checkSalesTotal = roundCurrency(checkSalesTotal + sale.totalAmount);
        break;
      case 'Faturado':
        billedSalesTotal = roundCurrency(billedSalesTotal + sale.totalAmount);
        break;
      case 'Vale':
        voucherSalesCount += 1;
        voucherItemsCount += sale.totalItems;
        break;
      case 'Bonificação':
        bonusSalesCount += 1;
        bonusSalesTotal = roundCurrency(bonusSalesTotal + sale.totalAmount);
        break;
    }
  }

  const totalSalesRevenue = roundCurrency(
    cashSalesTotal +
      pixSalesTotal +
      debitSalesTotal +
      creditSalesTotal +
      checkSalesTotal +
      billedSalesTotal
  );

  let totalEntries = 0;
  let totalWithdrawals = 0;
  for (const mov of monthMovements) {
    if (mov.type === 'entry') {
      totalEntries = roundCurrency(totalEntries + mov.amount);
    } else if (mov.type === 'withdrawal') {
      totalWithdrawals = roundCurrency(totalWithdrawals + mov.amount);
    }
  }

  const totalFinancialMovements = roundCurrency(
    totalSalesRevenue + totalEntries - totalWithdrawals
  );

  const saleItemsBySaleId =
    monthSales.length > 0
      ? await fetchSaleItemsForSales(
          uid,
          monthSales.map((s) => s.id),
          {}
        )
      : {};

  const productSummaries = buildProductSalesSummary(
    monthSales,
    saleItemsBySaleId
  );

  const totalProductsQuantity = productSummaries.reduce(
    (acc, item) => acc + item.totalQuantity,
    0
  );

  return {
    monthIso,
    monthLabel: formatMonthIsoLabel(monthIso),
    closingsCount: monthClosings.length,
    totalSalesCount: monthSales.length,
    totalProductsQuantity,
    productSummaries,
    cashSalesTotal,
    pixSalesTotal,
    debitSalesTotal,
    creditSalesTotal,
    checkSalesTotal,
    billedSalesTotal,
    totalSalesRevenue,
    totalEntries,
    totalWithdrawals,
    totalFinancialMovements,
    voucherSalesCount,
    voucherItemsCount,
    bonusSalesCount,
    bonusSalesTotal,
  };
}

export async function createBrand(uid: string, name: string): Promise<string> {
  const safeUid = sanitizeId(uid);
  const cleanName = name.trim().slice(0, FIELD_LIMITS.BRAND_NAME_MAX);
  if (cleanName.length < FIELD_LIMITS.BRAND_NAME_MIN) {
    throw new Error('Informe o nome da marca.');
  }
  if (cleanName.toUpperCase() === NO_BRAND_LABEL) {
    throw new Error(`"${NO_BRAND_LABEL}" já é uma opção padrão do sistema.`);
  }

  const brandId = sanitizeId(generateFirestoreId('brd'));
  const now = createNowTimestamp();
  const brands = readJson<StoredBrand[]>(STORAGE_KEYS.BRANDS, []);
  const nextSortOrder = getNextSortOrder(brands);

  writeJson(STORAGE_KEYS.BRANDS, [
    ...brands,
    {
      id: brandId,
      ownerId: safeUid,
      name: cleanName,
      ...(typeof nextSortOrder === 'number' ? { sortOrder: nextSortOrder } : {}),
      createdAt: now,
      updatedAt: now,
    },
  ]);

  return brandId;
}

export async function reorderBrands(orderedBrandIds: string[]): Promise<void> {
  if (orderedBrandIds.length === 0) return;

  const safeIds = orderedBrandIds.map((id) => sanitizeId(id));
  const sorted = sortByCustomOrder(readJson<StoredBrand[]>(STORAGE_KEYS.BRANDS, []));
  const byId = new Map(sorted.map((b) => [b.id, b]));
  const scopedSet = new Set(safeIds.filter((id) => byId.has(id)));
  if (scopedSet.size === 0) return;

  const slots: number[] = [];
  sorted.forEach((b, idx) => {
    if (scopedSet.has(b.id)) {
      slots.push(idx);
    }
  });

  const orderedSubset = safeIds
    .map((id) => byId.get(id))
    .filter((b): b is StoredBrand => Boolean(b));

  const merged = [...sorted];
  slots.forEach((slotIdx, i) => {
    const item = orderedSubset[i];
    if (item) {
      merged[slotIdx] = item;
    }
  });

  const now = createNowTimestamp();
  const normalized: StoredBrand[] = merged.map((b, idx) => ({
    ...b,
    sortOrder: idx,
    updatedAt: scopedSet.has(b.id) ? now : b.updatedAt,
  }));

  writeJson(STORAGE_KEYS.BRANDS, normalized);
}

export async function updateBrand(
  _uid: string,
  brandId: string,
  newName: string,
  _linkedProducts: Product[]
): Promise<void> {
  const safeBrandId = sanitizeId(brandId);
  const cleanName = newName.trim().slice(0, FIELD_LIMITS.BRAND_NAME_MAX);
  if (cleanName.length < FIELD_LIMITS.BRAND_NAME_MIN) {
    throw new Error('Informe o nome da marca.');
  }
  if (cleanName.toUpperCase() === NO_BRAND_LABEL) {
    throw new Error(`"${NO_BRAND_LABEL}" já é uma opção padrão do sistema.`);
  }

  const now = createNowTimestamp();
  const brands = readJson<StoredBrand[]>(STORAGE_KEYS.BRANDS, []);
  const nextBrands = brands.map((b) =>
    b.id === safeBrandId ? { ...b, name: cleanName, updatedAt: now } : b
  );
  writeJson(STORAGE_KEYS.BRANDS, nextBrands);

  const products = readJson<StoredProduct[]>(STORAGE_KEYS.PRODUCTS, []);
  const nextProducts = products.map((p) =>
    p.brandId === safeBrandId
      ? { ...p, brandName: cleanName, updatedAt: now }
      : p
  );
  writeJson(STORAGE_KEYS.PRODUCTS, nextProducts);
}

export async function deleteBrand(
  _uid: string,
  brandId: string,
  _linkedProducts: Product[]
): Promise<void> {
  const safeBrandId = sanitizeId(brandId);
  const now = createNowTimestamp();

  const products = readJson<StoredProduct[]>(STORAGE_KEYS.PRODUCTS, []);
  const nextProducts = products.map((p) =>
    p.brandId === safeBrandId
      ? { ...p, brandId: '', brandName: NO_BRAND_LABEL, updatedAt: now }
      : p
  );
  writeJson(STORAGE_KEYS.PRODUCTS, nextProducts);

  const brands = readJson<StoredBrand[]>(STORAGE_KEYS.BRANDS, []);
  writeJson(
    STORAGE_KEYS.BRANDS,
    brands.filter((b) => b.id !== safeBrandId)
  );
}

export async function createProduct(
  uid: string,
  input: {
    name: string;
    brandId: string;
    brandName: string;
    price: number;
    code: string;
    status: 'active' | 'inactive';
  }
): Promise<string> {
  const safeUid = sanitizeId(uid);
  const name = input.name.trim().slice(0, FIELD_LIMITS.PRODUCT_NAME_MAX);
  const brandId = input.brandId ? sanitizeId(input.brandId) : '';
  const brandName = (
    brandId ? input.brandName.trim() : NO_BRAND_LABEL
  ).slice(0, FIELD_LIMITS.BRAND_NAME_MAX);
  const price = roundCurrency(input.price);
  const code = input.code.trim().slice(0, FIELD_LIMITS.PRODUCT_CODE_MAX);

  if (name.length < FIELD_LIMITS.PRODUCT_NAME_MIN) {
    throw new Error('Informe o nome do produto.');
  }
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    price > FIELD_LIMITS.PRODUCT_PRICE_MAX
  ) {
    throw new Error('O preço de venda deve ser maior que R$ 0,00.');
  }

  const productId = sanitizeId(generateFirestoreId('prd'));
  const now = createNowTimestamp();
  const products = readJson<StoredProduct[]>(STORAGE_KEYS.PRODUCTS, []);
  const nextSortOrder = getNextSortOrder(products);

  writeJson(STORAGE_KEYS.PRODUCTS, [
    ...products,
    {
      id: productId,
      ownerId: safeUid,
      name,
      brandId,
      brandName,
      price,
      code,
      status: input.status,
      ...(typeof nextSortOrder === 'number' ? { sortOrder: nextSortOrder } : {}),
      createdAt: now,
      updatedAt: now,
    },
  ]);

  return productId;
}

export async function reorderProducts(orderedProductIds: string[]): Promise<void> {
  if (orderedProductIds.length === 0) return;

  const safeIds = orderedProductIds.map((id) => sanitizeId(id));
  const sorted = sortByCustomOrder(
    readJson<StoredProduct[]>(STORAGE_KEYS.PRODUCTS, [])
  );
  const byId = new Map(sorted.map((p) => [p.id, p]));
  const scopedSet = new Set(safeIds.filter((id) => byId.has(id)));
  if (scopedSet.size === 0) return;

  const slots: number[] = [];
  sorted.forEach((p, idx) => {
    if (scopedSet.has(p.id)) {
      slots.push(idx);
    }
  });

  const orderedSubset = safeIds
    .map((id) => byId.get(id))
    .filter((p): p is StoredProduct => Boolean(p));

  const merged = [...sorted];
  slots.forEach((slotIdx, i) => {
    const item = orderedSubset[i];
    if (item) {
      merged[slotIdx] = item;
    }
  });

  const now = createNowTimestamp();
  const normalized: StoredProduct[] = merged.map((p, idx) => ({
    ...p,
    sortOrder: idx,
    updatedAt: scopedSet.has(p.id) ? now : p.updatedAt,
  }));

  writeJson(STORAGE_KEYS.PRODUCTS, normalized);
}

export async function updateProduct(
  productId: string,
  input: {
    name: string;
    brandId: string;
    brandName: string;
    price: number;
    code: string;
    status: 'active' | 'inactive';
  }
): Promise<void> {
  const safeProductId = sanitizeId(productId);
  const name = input.name.trim().slice(0, FIELD_LIMITS.PRODUCT_NAME_MAX);
  const brandId = input.brandId ? sanitizeId(input.brandId) : '';
  const brandName = (
    brandId ? input.brandName.trim() : NO_BRAND_LABEL
  ).slice(0, FIELD_LIMITS.BRAND_NAME_MAX);
  const price = roundCurrency(input.price);
  const code = input.code.trim().slice(0, FIELD_LIMITS.PRODUCT_CODE_MAX);

  if (name.length < FIELD_LIMITS.PRODUCT_NAME_MIN) {
    throw new Error('Informe o nome do produto.');
  }
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    price > FIELD_LIMITS.PRODUCT_PRICE_MAX
  ) {
    throw new Error('O preço de venda deve ser maior que R$ 0,00.');
  }

  const now = createNowTimestamp();
  const products = readJson<StoredProduct[]>(STORAGE_KEYS.PRODUCTS, []);
  const nextProducts = products.map((p) =>
    p.id === safeProductId
      ? {
          ...p,
          name,
          brandId,
          brandName,
          price,
          code,
          status: input.status,
          updatedAt: now,
        }
      : p
  );
  writeJson(STORAGE_KEYS.PRODUCTS, nextProducts);
}

export async function toggleProductStatus(
  productId: string,
  nextStatus: 'active' | 'inactive'
): Promise<void> {
  const safeProductId = sanitizeId(productId);
  const now = createNowTimestamp();
  const products = readJson<StoredProduct[]>(STORAGE_KEYS.PRODUCTS, []);
  const nextProducts = products.map((p) =>
    p.id === safeProductId
      ? { ...p, status: nextStatus, updatedAt: now }
      : p
  );
  writeJson(STORAGE_KEYS.PRODUCTS, nextProducts);
}

export async function deleteProduct(productId: string): Promise<void> {
  const safeProductId = sanitizeId(productId);
  const products = readJson<StoredProduct[]>(STORAGE_KEYS.PRODUCTS, []);
  writeJson(
    STORAGE_KEYS.PRODUCTS,
    products.filter((p) => p.id !== safeProductId)
  );
}

export async function finalizeSale(
  uid: string,
  cashRegister: CashRegister,
  cartItems: CartItem[],
  paymentMethod: PaymentMethod
): Promise<CompletedSaleReceipt> {
  const safeUid = sanitizeId(uid);
  const safeRegisterId = sanitizeId(cashRegister.id);
  const safePaymentMethodId = sanitizeId(paymentMethod.id);

  if (cashRegister.status !== 'open') {
    throw new Error(
      'Não há um caixa aberto vinculado para finalizar a venda.'
    );
  }
  if (cartItems.length === 0) {
    throw new Error('Não é possível finalizar uma venda sem produtos.');
  }

  for (const item of cartItems) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error(
        `Quantidade inválida para o produto "${item.productName}".`
      );
    }
    if (!Number.isFinite(item.unitPrice) || item.unitPrice <= 0) {
      throw new Error(
        `Preço unitário inválido para o produto "${item.productName}".`
      );
    }
  }

  const totalItems = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const totalAmount = roundCurrency(
    cartItems.reduce(
      (acc, item) => acc + roundCurrency(item.unitPrice * item.quantity),
      0
    )
  );

  if (totalItems <= 0 || totalItems > FIELD_LIMITS.SALE_ITEMS_MAX) {
    throw new Error('Quantidade total de itens fora do limite permitido.');
  }
  if (totalAmount <= 0 || totalAmount > FIELD_LIMITS.SALE_TOTAL_MAX) {
    throw new Error('Valor total da venda inválido.');
  }

  const { dateStr, timeStr } = getBrasiliaDateTime(new Date());
  const saleId = sanitizeId(generateFirestoreId('sale'));
  const now = createNowTimestamp();

  const newSale: StoredSale = {
    id: saleId,
    ownerId: safeUid,
    cashRegisterId: safeRegisterId,
    cashRegisterResponsible: cashRegister.responsibleName.slice(
      0,
      FIELD_LIMITS.RESPONSIBLE_MAX
    ),
    paymentMethodId: safePaymentMethodId,
    paymentMethodName: paymentMethod.name,
    totalItems,
    totalAmount,
    saleDateBrasilia: dateStr,
    saleTimeBrasilia: timeStr,
    createdAt: now,
  };

  const newItems: StoredSaleItem[] = cartItems.map((item, idx) => ({
    id: sanitizeId(`item_${idx + 1}_${generateFirestoreId('i')}`),
    ownerId: safeUid,
    saleId,
    productId: sanitizeId(item.productId),
    productName: item.productName.slice(0, FIELD_LIMITS.PRODUCT_NAME_MAX),
    brandName: (item.brandName || NO_BRAND_LABEL).slice(
      0,
      FIELD_LIMITS.BRAND_NAME_MAX
    ),
    productCode: (item.productCode || '').slice(0, FIELD_LIMITS.PRODUCT_CODE_MAX),
    unitPrice: roundCurrency(item.unitPrice),
    quantity: item.quantity,
    subtotal: roundCurrency(item.unitPrice * item.quantity),
    createdAt: now,
  }));

  const sales = readJson<StoredSale[]>(STORAGE_KEYS.SALES, []);
  const allSaleItems = readJson<Record<string, StoredSaleItem[]>>(
    STORAGE_KEYS.SALE_ITEMS,
    {}
  );

  writeJson(STORAGE_KEYS.SALE_ITEMS, {
    ...allSaleItems,
    [saleId]: newItems,
  });
  writeJson(STORAGE_KEYS.SALES, [...sales, newSale]);

  return {
    saleId,
    totalItems,
    totalAmount,
    paymentMethodName: paymentMethod.name,
    saleDateBrasilia: dateStr,
    saleTimeBrasilia: timeStr,
    items: cartItems.map((i) => ({ ...i })),
  };
}

export interface LocalBackupPayload {
  app: 'Frente de Caixa';
  version: number;
  exportedAtIso: string;
  exportedAtBrasilia: string;
  entries: Record<string, string>;
}

export interface LocalBackupSummary {
  exportedAtBrasilia: string;
  productsCount: number;
  brandsCount: number;
  salesCount: number;
  closingsCount: number;
  hasOpenRegister: boolean;
}

function summarizeBackupEntries(
  entries: Record<string, string>,
  exportedAtBrasilia: string
): LocalBackupSummary {
  const safeParseArray = (key: string): unknown[] => {
    const raw = entries[key];
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  let hasOpenRegister = false;
  const activeRaw = entries[STORAGE_KEYS.ACTIVE_REGISTER_ID];
  if (activeRaw) {
    try {
      hasOpenRegister = Boolean(JSON.parse(activeRaw));
    } catch {
      hasOpenRegister = false;
    }
  }

  return {
    exportedAtBrasilia,
    productsCount: safeParseArray(STORAGE_KEYS.PRODUCTS).length,
    brandsCount: safeParseArray(STORAGE_KEYS.BRANDS).length,
    salesCount: safeParseArray(STORAGE_KEYS.SALES).length,
    closingsCount: safeParseArray(STORAGE_KEYS.CASH_CLOSINGS).length,
    hasOpenRegister,
  };
}

export function exportAllLocalDataBackup(): {
  jsonText: string;
  filename: string;
  summary: LocalBackupSummary;
} {
  const entries: Record<string, string> = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key && key.startsWith(`${STORAGE_PREFIX}:`)) {
      const value = window.localStorage.getItem(key);
      if (value !== null) {
        entries[key] = value;
      }
    }
  }

  const now = new Date();
  const { dateStr, fullStr } = getBrasiliaDateTime(now);
  const [dd = '01', mm = '01', yyyy = '2026'] = dateStr.split('/');

  const payload: LocalBackupPayload = {
    app: 'Frente de Caixa',
    version: 1,
    exportedAtIso: now.toISOString(),
    exportedAtBrasilia: fullStr,
    entries,
  };

  return {
    jsonText: JSON.stringify(payload, null, 2),
    filename: `backup-frente-de-caixa-${yyyy}-${mm}-${dd}.json`,
    summary: summarizeBackupEntries(entries, fullStr),
  };
}

export function parseAndValidateBackup(rawJsonText: string): {
  payload: LocalBackupPayload;
  summary: LocalBackupSummary;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    throw new Error('O arquivo selecionado não é um JSON válido.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Formato de arquivo de backup inválido.');
  }

  const obj = parsed as Partial<LocalBackupPayload>;
  if (obj.app !== 'Frente de Caixa' || typeof obj.entries !== 'object' || !obj.entries) {
    throw new Error(
      'Este arquivo não pertence ao backup do aplicativo Frente de Caixa.'
    );
  }

  const sanitizedEntries: Record<string, string> = {};
  for (const [key, val] of Object.entries(obj.entries)) {
    if (!key.startsWith(`${STORAGE_PREFIX}:`) || typeof val !== 'string') {
      continue;
    }
    if (key !== `${STORAGE_PREFIX}:catalogViewMode` && key !== `${STORAGE_PREFIX}:catalogGroupByBrand`) {
      try {
        JSON.parse(val);
      } catch {
        throw new Error('O arquivo de backup contém dados corrompidos.');
      }
    }
    sanitizedEntries[key] = val;
  }

  if (Object.keys(sanitizedEntries).length === 0) {
    throw new Error('Nenhum dado do sistema foi encontrado neste arquivo de backup.');
  }

  const exportedAtBrasilia =
    typeof obj.exportedAtBrasilia === 'string' && obj.exportedAtBrasilia.trim()
      ? obj.exportedAtBrasilia
      : 'Data não informada';

  const payload: LocalBackupPayload = {
    app: 'Frente de Caixa',
    version: typeof obj.version === 'number' ? obj.version : 1,
    exportedAtIso:
      typeof obj.exportedAtIso === 'string' ? obj.exportedAtIso : new Date().toISOString(),
    exportedAtBrasilia,
    entries: sanitizedEntries,
  };

  return {
    payload,
    summary: summarizeBackupEntries(sanitizedEntries, exportedAtBrasilia),
  };
}

export function restoreLocalDataBackup(payload: LocalBackupPayload): void {
  const keysToRemove: string[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key && key.startsWith(`${STORAGE_PREFIX}:`)) {
      keysToRemove.push(key);
    }
  }
  for (const key of keysToRemove) {
    window.localStorage.removeItem(key);
  }

  for (const [key, val] of Object.entries(payload.entries)) {
    if (key.startsWith(`${STORAGE_PREFIX}:`) && typeof val === 'string') {
      window.localStorage.setItem(key, val);
    }
  }

  Object.values(STORAGE_KEYS).forEach((storageKey) => {
    notifyStorageKey(storageKey);
  });
}

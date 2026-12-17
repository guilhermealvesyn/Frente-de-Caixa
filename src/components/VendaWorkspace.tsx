import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GripVertical,
  LayoutGrid,
  List,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  Brand,
  CartItem,
  CashRegister,
  CompletedSaleReceipt,
  NO_BRAND_LABEL,
  PaymentMethod,
  Product,
  VendaSection,
} from '../types/pos';
import { formatBRL, roundCurrency } from '../utils/formatters';
import { BrandManagement } from './BrandManagement';
import { CartPanel } from './CartPanel';
import { CheckoutModal } from './CheckoutModal';
import { ProductManagement } from './ProductManagement';

interface VendaWorkspaceProps {
  products: Product[];
  brands: Brand[];
  paymentMethods: PaymentMethod[];
  cashRegister: CashRegister;
  onCreateBrand: (name: string) => Promise<void>;
  onUpdateBrand: (brandId: string, newName: string) => Promise<void>;
  onDeleteBrand: (brandId: string) => Promise<void>;
  onCreateProduct: (input: {
    name: string;
    brandId: string;
    brandName: string;
    price: number;
    code: string;
    status: 'active' | 'inactive';
  }) => Promise<void>;
  onUpdateProduct: (
    productId: string,
    input: {
      name: string;
      brandId: string;
      brandName: string;
      price: number;
      code: string;
      status: 'active' | 'inactive';
    }
  ) => Promise<void>;
  onToggleProductStatus: (
    productId: string,
    nextStatus: 'active' | 'inactive'
  ) => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
  onReorderProducts: (orderedProductIds: string[]) => Promise<void>;
  onReorderBrands: (orderedBrandIds: string[]) => Promise<void>;
  onFinalizeSale: (
    cartItems: CartItem[],
    paymentMethod: PaymentMethod
  ) => Promise<CompletedSaleReceipt>;
}

type CatalogViewMode = 'list' | 'grid';

interface BrandProductGroup {
  key: string;
  label: string;
  products: Product[];
}

const VIEW_MODE_STORAGE_KEY = 'frente_caixa_local_v1:catalogViewMode';

function readStoredViewMode(): CatalogViewMode {
  try {
    return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'grid'
      ? 'grid'
      : 'list';
  } catch {
    return 'list';
  }
}

function moveArrayItem<T>(items: T[], fromIdx: number, toIdx: number): T[] {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= items.length ||
    toIdx >= items.length ||
    fromIdx === toIdx
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function VendaWorkspace({
  products,
  brands,
  paymentMethods,
  cashRegister,
  onCreateBrand,
  onUpdateBrand,
  onDeleteBrand,
  onCreateProduct,
  onUpdateProduct,
  onToggleProductStatus,
  onDeleteProduct,
  onReorderProducts,
  onReorderBrands,
  onFinalizeSale,
}: VendaWorkspaceProps) {
  const [section, setSection] = useState<VendaSection>('pdv');
  const [searchTerm, setSearchTerm] = useState('');
  const [brandFilter, setBrandFilter] = useState<string>('ALL');
  const [viewMode, setViewModeState] = useState<CatalogViewMode>(readStoredViewMode);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [isReordering, setIsReordering] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  const [draggingState, setDraggingState] = useState<{
    productId: string;
    scopeKey: string;
    initialOrder: string[];
  } | null>(null);
  const [previewOrderIds, setPreviewOrderIds] = useState<string[] | null>(null);
  const previewOrderRef = useRef<string[] | null>(null);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<CompletedSaleReceipt | null>(null);

  function setViewMode(mode: CatalogViewMode) {
    setViewModeState(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage quota errors on UI preference
    }
  }

  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'active'),
    [products]
  );

  const filteredSaleProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeProducts.filter((prod) => {
      const matchesQuery =
        !q ||
        prod.name.toLowerCase().includes(q) ||
        prod.code.toLowerCase().includes(q) ||
        (prod.brandName || '').toLowerCase().includes(q);
      const matchesBrand =
        brandFilter === 'ALL' ||
        (brandFilter === 'NONE' && !prod.brandId) ||
        prod.brandId === brandFilter;
      return matchesQuery && matchesBrand;
    });
  }, [activeProducts, searchTerm, brandFilter]);

  const brandOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    brands.forEach((b, index) => {
      map.set(b.id, index);
    });
    return map;
  }, [brands]);

  const groupedProducts = useMemo<BrandProductGroup[]>(() => {
    const byGroup = new Map<string, BrandProductGroup>();

    for (const prod of filteredSaleProducts) {
      const key = prod.brandId || 'NONE';
      const label = prod.brandName || NO_BRAND_LABEL;
      const existing = byGroup.get(key);
      if (existing) {
        existing.products.push(prod);
      } else {
        byGroup.set(key, {
          key,
          label,
          products: [prod],
        });
      }
    }

    return Array.from(byGroup.values()).sort((a, b) => {
      if (a.key === 'NONE' && b.key !== 'NONE') return 1;
      if (b.key === 'NONE' && a.key !== 'NONE') return -1;
      const orderA = brandOrderMap.get(a.key) ?? Number.MAX_SAFE_INTEGER;
      const orderB = brandOrderMap.get(b.key) ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return a.label.localeCompare(b.label, 'pt-BR');
    });
  }, [filteredSaleProducts, brandOrderMap]);

  const realBrandKeysInView = useMemo(
    () => groupedProducts.filter((g) => g.key !== 'NONE').map((g) => g.key),
    [groupedProducts]
  );

  const cartTotals = useMemo(() => {
    const totalItems = cart.reduce((acc, item) => acc + item.quantity, 0);
    const totalAmount = roundCurrency(
      cart.reduce((acc, item) => acc + item.subtotal, 0)
    );
    return { totalItems, totalAmount };
  }, [cart]);

  const cartQuantityByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      map.set(item.productId, item.quantity);
    }
    return map;
  }, [cart]);

  useEffect(() => {
    if (!draggingState) return;
    const activeDrag = draggingState;

    function handlePointerMove(ev: PointerEvent) {
      if (ev.clientY < 96) {
        window.scrollBy({ top: -16 });
      } else if (ev.clientY > window.innerHeight - 96) {
        window.scrollBy({ top: 16 });
      }

      const elements = document.elementsFromPoint(ev.clientX, ev.clientY);
      let targetProductId: string | null = null;
      for (const el of elements) {
        if (!(el instanceof HTMLElement)) continue;
        const elId = el.dataset.productReorderId;
        const elScope = el.dataset.reorderScope;
        if (elId && elScope === activeDrag.scopeKey) {
          targetProductId = elId;
          break;
        }
      }

      if (!targetProductId || targetProductId === activeDrag.productId) {
        return;
      }

      const currentOrder = previewOrderRef.current ?? activeDrag.initialOrder;
      const fromIdx = currentOrder.indexOf(activeDrag.productId);
      const toIdx = currentOrder.indexOf(targetProductId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;

      const nextOrder = moveArrayItem(currentOrder, fromIdx, toIdx);
      previewOrderRef.current = nextOrder;
      setPreviewOrderIds(nextOrder);
    }

    async function handlePointerFinish() {
      const finalOrder = previewOrderRef.current;
      const changed =
        finalOrder !== null &&
        finalOrder.some((id, idx) => id !== activeDrag.initialOrder[idx]);

      setDraggingState(null);
      setPreviewOrderIds(null);
      previewOrderRef.current = null;

      if (changed && finalOrder) {
        setReorderError(null);
        setSavingOrder(true);
        try {
          await onReorderProducts(finalOrder);
        } catch (err) {
          setReorderError(
            err instanceof Error
              ? err.message
              : 'Não foi possível salvar a nova ordem dos produtos.'
          );
        } finally {
          setSavingOrder(false);
        }
      }
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerFinish);
    window.addEventListener('pointercancel', handlePointerFinish);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerFinish);
      window.removeEventListener('pointercancel', handlePointerFinish);
    };
  }, [draggingState, onReorderProducts]);

  function toggleGroupCollapsed(groupKey: string) {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupKey]: !prev[groupKey],
    }));
  }

  function handleExpandOrCollapseAll() {
    const anyExpanded = groupedProducts.some((g) => !collapsedGroups[g.key]);
    const next: Record<string, boolean> = {};
    for (const group of groupedProducts) {
      next[group.key] = anyExpanded;
    }
    setCollapsedGroups(next);
  }

  function handleToggleReorderMode() {
    setReorderError(null);
    setIsReordering((prev) => {
      const next = !prev;
      if (next) {
        setSearchTerm('');
      }
      return next;
    });
  }

  function startProductDrag(
    ev: ReactPointerEvent<HTMLButtonElement>,
    productId: string,
    scopeKey: string,
    scopeProductIds: string[]
  ) {
    if (savingOrder) return;
    ev.preventDefault();
    ev.stopPropagation();
    previewOrderRef.current = scopeProductIds;
    setPreviewOrderIds(scopeProductIds);
    setDraggingState({
      productId,
      scopeKey,
      initialOrder: scopeProductIds,
    });
  }

  async function handleMoveProduct(
    scopeProductIds: string[],
    fromIdx: number,
    toIdx: number
  ) {
    const nextIds = moveArrayItem(scopeProductIds, fromIdx, toIdx);
    if (nextIds === scopeProductIds) return;
    setReorderError(null);
    setSavingOrder(true);
    try {
      await onReorderProducts(nextIds);
    } catch (err) {
      setReorderError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a nova ordem dos produtos.'
      );
    } finally {
      setSavingOrder(false);
    }
  }

  async function handleMoveBrand(brandId: string, delta: -1 | 1) {
    const idx = realBrandKeysInView.indexOf(brandId);
    if (idx < 0) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= realBrandKeysInView.length) return;
    const nextBrandIds = moveArrayItem(realBrandKeysInView, idx, targetIdx);
    setReorderError(null);
    setSavingOrder(true);
    try {
      await onReorderBrands(nextBrandIds);
    } catch (err) {
      setReorderError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a nova ordem das marcas.'
      );
    } finally {
      setSavingOrder(false);
    }
  }

  function resolveScopedProducts(
    scopeKey: string,
    baseProducts: Product[]
  ): Product[] {
    if (
      !draggingState ||
      draggingState.scopeKey !== scopeKey ||
      !previewOrderIds
    ) {
      return baseProducts;
    }
    const byId = new Map(baseProducts.map((p) => [p.id, p]));
    return previewOrderIds
      .map((id) => byId.get(id))
      .filter((p): p is Product => Boolean(p));
  }

  function handleAddToCart(product: Product) {
    if (product.status !== 'active' || isReordering) return;
    setLastReceipt(null);
    setCart((prev) => {
      const existingIndex = prev.findIndex((i) => i.productId === product.id);
      if (existingIndex >= 0) {
        const updated = [...prev];
        const current = updated[existingIndex];
        const nextQty = current.quantity + 1;
        updated[existingIndex] = {
          ...current,
          unitPrice: product.price,
          productName: product.name,
          brandName: product.brandName || NO_BRAND_LABEL,
          productCode: product.code || '',
          quantity: nextQty,
          subtotal: roundCurrency(product.price * nextQty),
        };
        return updated;
      }
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          brandName: product.brandName || NO_BRAND_LABEL,
          productCode: product.code || '',
          unitPrice: product.price,
          quantity: 1,
          subtotal: roundCurrency(product.price),
        },
      ];
    });
  }

  function handleUpdateQuantity(productId: string, delta: number) {
    setCart((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const nextQty = Math.max(1, item.quantity + delta);
        return {
          ...item,
          quantity: nextQty,
          subtotal: roundCurrency(item.unitPrice * nextQty),
        };
      })
    );
  }

  function handleDecrementFromCatalog(productId: string) {
    const qty = cartQuantityByProduct.get(productId) || 0;
    if (qty <= 1) {
      handleRemoveItem(productId);
    } else {
      handleUpdateQuantity(productId, -1);
    }
  }

  function handleRemoveItem(productId: string) {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  }

  function handleClearCart() {
    setCart([]);
  }

  async function handleConfirmSale(paymentMethod: PaymentMethod) {
    const activeIds = new Set(activeProducts.map((p) => p.id));
    const inactiveItem = cart.find((item) => !activeIds.has(item.productId));
    if (inactiveItem) {
      throw new Error(
        `O produto "${inactiveItem.productName}" foi desativado ou removido do catálogo. Remova-o do carrinho para continuar.`
      );
    }
    const receipt = await onFinalizeSale(cart, paymentMethod);
    setCart([]);
    setCheckoutOpen(false);
    setLastReceipt(receipt);
  }

  const isSearching = searchTerm.trim().length > 0;
  const allCollapsed =
    groupedProducts.length > 0 &&
    groupedProducts.every((g) => Boolean(collapsedGroups[g.key]));

  function renderCatalogItems(scopeKey: string, scopeProducts: Product[]) {
    const orderedProducts = resolveScopedProducts(scopeKey, scopeProducts);
    const scopeIds = orderedProducts.map((p) => p.id);

    if (viewMode === 'list') {
      return (
        <div className="divide-y divide-[#E1E5EA] border-t border-[#E1E5EA]">
          {orderedProducts.map((product, idx) => {
            const qtyInCart = cartQuantityByProduct.get(product.id) || 0;
            const isBeingDragged = draggingState?.productId === product.id;

            return (
              <div
                key={product.id}
                data-product-reorder-id={isReordering ? product.id : undefined}
                data-reorder-scope={isReordering ? scopeKey : undefined}
                className={`px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                  isBeingDragged
                    ? 'bg-[#EFF6FC] ring-2 ring-[#0078D4] relative z-10 shadow-sm'
                    : qtyInCart > 0 && !isReordering
                      ? 'bg-[#EFF6FC]/45'
                      : 'hover:bg-[#FAFBFC]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {isReordering && (
                    <button
                      type="button"
                      onPointerDown={(ev) =>
                        startProductDrag(ev, product.id, scopeKey, scopeIds)
                      }
                      aria-label={`Arrastar para mover ${product.name}`}
                      title="Segure e arraste para mover"
                      className="w-9 h-9 rounded-md border border-[#E1E5EA] bg-[#FAFBFC] hover:bg-[#EFF6FC] hover:border-[#0078D4]/50 text-[#707070] hover:text-[#0078D4] flex items-center justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing"
                    >
                      <GripVertical className="w-4 h-4" />
                    </button>
                  )}

                  {isReordering && (
                    <span className="text-xs font-mono-tabular font-semibold text-[#707070] w-6 text-right shrink-0">
                      {idx + 1}.
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#333333] truncate">
                      {product.name}
                    </p>
                    {product.code && (
                      <p className="text-xs text-[#707070] font-mono-tabular truncate">
                        Cód. {product.code}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-sm font-semibold text-[#333333] font-mono-tabular text-right min-w-[74px]">
                    {formatBRL(product.price)}
                  </span>

                  {isReordering ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || savingOrder}
                        onClick={() => handleMoveProduct(scopeIds, idx, 0)}
                        aria-label={`Enviar ${product.name} para o topo`}
                        title="Enviar para o primeiro lugar"
                        className="w-9 h-9 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] hover:border-[#0078D4]/50 disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUpToLine className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0 || savingOrder}
                        onClick={() => handleMoveProduct(scopeIds, idx, idx - 1)}
                        aria-label={`Mover ${product.name} para cima`}
                        title="Mover uma posição para cima"
                        className="w-9 h-9 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] hover:border-[#0078D4]/50 disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === scopeIds.length - 1 || savingOrder}
                        onClick={() => handleMoveProduct(scopeIds, idx, idx + 1)}
                        aria-label={`Mover ${product.name} para baixo`}
                        title="Mover uma posição para baixo"
                        className="w-9 h-9 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] hover:border-[#0078D4]/50 disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </div>
                  ) : qtyInCart > 0 ? (
                    <div className="inline-flex items-center border border-[#0078D4]/40 rounded-md bg-white">
                      <button
                        type="button"
                        onClick={() => handleDecrementFromCatalog(product.id)}
                        aria-label={`Remover uma unidade de ${product.name}`}
                        className="w-9 h-9 flex items-center justify-center text-[#0078D4] hover:bg-[#EFF6FC] rounded-l-md transition-colors cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center text-xs font-bold text-[#0078D4] font-mono-tabular select-none">
                        {qtyInCart}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAddToCart(product)}
                        aria-label={`Adicionar mais uma unidade de ${product.name}`}
                        className="w-9 h-9 flex items-center justify-center text-[#0078D4] hover:bg-[#EFF6FC] rounded-r-md transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleAddToCart(product)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-md bg-[#0078D4] hover:bg-[#106EBE] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Adicionar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    return (
      <div className="p-3.5 border-t border-[#E1E5EA] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
        {orderedProducts.map((product, idx) => {
          const qtyInCart = cartQuantityByProduct.get(product.id) || 0;
          const isBeingDragged = draggingState?.productId === product.id;

          return (
            <div
              key={product.id}
              data-product-reorder-id={isReordering ? product.id : undefined}
              data-reorder-scope={isReordering ? scopeKey : undefined}
              className={`border rounded-md p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                isBeingDragged
                  ? 'bg-[#EFF6FC] border-[#0078D4] ring-2 ring-[#0078D4] shadow-sm'
                  : qtyInCart > 0 && !isReordering
                    ? 'bg-[#EFF6FC]/45 border-[#0078D4]/40'
                    : 'bg-white border-[#E1E5EA] hover:border-[#0078D4]/50'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {isReordering && (
                  <button
                    type="button"
                    onPointerDown={(ev) =>
                      startProductDrag(ev, product.id, scopeKey, scopeIds)
                    }
                    aria-label={`Arrastar para mover ${product.name}`}
                    title="Segure e arraste para mover"
                    className="w-8 h-8 rounded border border-[#E1E5EA] bg-[#FAFBFC] hover:bg-[#EFF6FC] text-[#707070] hover:text-[#0078D4] flex items-center justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing"
                  >
                    <GripVertical className="w-4 h-4" />
                  </button>
                )}

                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-medium text-[#333333] leading-snug line-clamp-2">
                    {isReordering && (
                      <span className="font-mono-tabular text-xs text-[#707070] mr-1.5">
                        {idx + 1}.
                      </span>
                    )}
                    {product.name}
                  </h3>
                  {product.code && (
                    <p className="text-[11px] text-[#707070] font-mono-tabular mt-0.5 truncate">
                      Cód. {product.code}
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-[#E1E5EA] flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#333333] font-mono-tabular">
                  {formatBRL(product.price)}
                </span>

                {isReordering ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0 || savingOrder}
                      onClick={() => handleMoveProduct(scopeIds, idx, 0)}
                      aria-label={`Enviar ${product.name} para o topo`}
                      title="Enviar para o primeiro lugar"
                      className="w-8 h-8 rounded border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowUpToLine className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === 0 || savingOrder}
                      onClick={() => handleMoveProduct(scopeIds, idx, idx - 1)}
                      aria-label={`Mover ${product.name} para cima`}
                      title="Mover para antes"
                      className="w-8 h-8 rounded border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === scopeIds.length - 1 || savingOrder}
                      onClick={() => handleMoveProduct(scopeIds, idx, idx + 1)}
                      aria-label={`Mover ${product.name} para baixo`}
                      title="Mover para depois"
                      className="w-8 h-8 rounded border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : qtyInCart > 0 ? (
                  <div className="inline-flex items-center border border-[#0078D4]/40 rounded-md bg-white">
                    <button
                      type="button"
                      onClick={() => handleDecrementFromCatalog(product.id)}
                      aria-label={`Remover uma unidade de ${product.name}`}
                      className="w-8 h-8 flex items-center justify-center text-[#0078D4] hover:bg-[#EFF6FC] rounded-l-md transition-colors cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-7 text-center text-xs font-bold text-[#0078D4] font-mono-tabular select-none">
                      {qtyInCart}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddToCart(product)}
                      aria-label={`Adicionar mais uma unidade de ${product.name}`}
                      className="w-8 h-8 flex items-center justify-center text-[#0078D4] hover:bg-[#EFF6FC] rounded-r-md transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleAddToCart(product)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#0078D4] hover:bg-[#106EBE] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-[#E1E5EA] rounded-lg px-4 py-2.5 shadow-sm">
        <div
          role="tablist"
          aria-label="Seções da aba Venda"
          className="inline-flex items-center gap-1 p-1 bg-[#F5F6F8] rounded-md border border-[#E1E5EA] self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'pdv'}
            onClick={() => setSection('pdv')}
            className={`px-3.5 py-1.5 rounded text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'pdv'
                ? 'bg-white text-[#0078D4] shadow-sm'
                : 'text-[#707070] hover:text-[#333333]'
            }`}
          >
            Ponto de Venda
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'produtos'}
            onClick={() => {
              setIsReordering(false);
              setSection('produtos');
            }}
            className={`px-3.5 py-1.5 rounded text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'produtos'
                ? 'bg-white text-[#0078D4] shadow-sm'
                : 'text-[#707070] hover:text-[#333333]'
            }`}
          >
            Produtos ({products.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'marcas'}
            onClick={() => {
              setIsReordering(false);
              setSection('marcas');
            }}
            className={`px-3.5 py-1.5 rounded text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'marcas'
                ? 'bg-white text-[#0078D4] shadow-sm'
                : 'text-[#707070] hover:text-[#333333]'
            }`}
          >
            Marcas ({brands.length})
          </button>
        </div>
      </div>

      {lastReceipt && (
        <div
          role="status"
          className="bg-white border border-[#16A34A]/40 rounded-lg px-4 py-3 shadow-sm flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#333333]">
                Venda registrada com sucesso
              </p>
              <p className="text-xs text-[#707070] font-mono-tabular truncate">
                {lastReceipt.totalItems}{' '}
                {lastReceipt.totalItems === 1 ? 'item' : 'itens'} ·{' '}
                {formatBRL(lastReceipt.totalAmount)} · {lastReceipt.paymentMethodName} ·{' '}
                {lastReceipt.saleDateBrasilia} {lastReceipt.saleTimeBrasilia}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLastReceipt(null)}
            aria-label="Fechar aviso de venda registrada"
            className="p-1.5 rounded-md text-[#707070] hover:text-[#333333] hover:bg-[#F5F6F8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {section === 'pdv' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 bg-white border border-[#E1E5EA] rounded-lg shadow-sm overflow-hidden flex flex-col">
            {/* Barra de pesquisa, filtro por marca, visualização e ordenação */}
            <div className="p-4 border-b border-[#E1E5EA] space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#707070] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchTerm}
                    disabled={isReordering}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={
                      isReordering
                        ? 'Conclua a ordenação para pesquisar...'
                        : 'Pesquisar produto por nome, código ou marca...'
                    }
                    className="w-full pl-9 pr-8 py-2 rounded-md border border-[#E1E5EA] bg-white disabled:bg-[#F5F6F8] disabled:text-[#707070] text-sm text-[#333333] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#0078D4]"
                  />
                  {searchTerm && !isReordering && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      aria-label="Limpar pesquisa"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#707070] hover:text-[#333333] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  aria-label="Filtrar produtos por marca"
                  value={brandFilter}
                  onChange={(e) => setBrandFilter(e.target.value)}
                  className="sm:w-44 px-3 py-2 rounded-md border border-[#E1E5EA] bg-white text-sm text-[#333333] focus:outline-none focus:border-[#0078D4]"
                >
                  <option value="ALL">Todas as marcas</option>
                  <option value="NONE">{NO_BRAND_LABEL}</option>
                  {brands.map((brand) => (
                    <option key={brand.id} value={brand.id}>
                      {brand.name}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-2 shrink-0">
                  <div
                    role="group"
                    aria-label="Modo de visualização do catálogo"
                    className="inline-flex items-center p-0.5 bg-[#F5F6F8] rounded-md border border-[#E1E5EA] shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      title="Exibição em lista compacta"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        viewMode === 'list'
                          ? 'bg-white text-[#0078D4] shadow-sm'
                          : 'text-[#707070] hover:text-[#333333]'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                      Lista
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      title="Exibição em grade"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        viewMode === 'grid'
                          ? 'bg-white text-[#0078D4] shadow-sm'
                          : 'text-[#707070] hover:text-[#333333]'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      Grade
                    </button>
                  </div>

                  {activeProducts.length > 1 && (
                    <button
                      type="button"
                      onClick={handleToggleReorderMode}
                      aria-pressed={isReordering}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isReordering
                          ? 'bg-[#0078D4] hover:bg-[#106EBE] text-white font-semibold shadow-sm'
                          : 'border border-[#E1E5EA] bg-white hover:bg-[#F5F6F8] text-[#525252] hover:text-[#333333] font-medium'
                      }`}
                    >
                      {isReordering ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Concluir
                        </>
                      ) : (
                        <>
                          <ArrowUpDown className="w-3.5 h-3.5 text-[#707070]" />
                          Ordenar
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {groupedProducts.length > 1 && !isSearching && (
                <div className="flex items-center justify-between text-xs text-[#707070]">
                  <span className="font-mono-tabular">
                    {filteredSaleProducts.length}{' '}
                    {filteredSaleProducts.length === 1 ? 'produto' : 'produtos'} em{' '}
                    {groupedProducts.length}{' '}
                    {groupedProducts.length === 1 ? 'marca' : 'marcas'}
                  </span>
                  <button
                    type="button"
                    onClick={handleExpandOrCollapseAll}
                    className="text-xs font-medium text-[#0078D4] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {allCollapsed ? 'Expandir todas as marcas' : 'Recolher todas'}
                  </button>
                </div>
              )}
            </div>

            {isReordering && (
              <div className="px-4 py-2.5 bg-[#EFF6FC] border-b border-[#0078D4]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs text-[#005A9E]">
                  Segure e arraste pela alça ou clique nas setas para movimentar a ordem. A organização fica salva automaticamente entre os caixas.
                </p>
                {savingOrder && (
                  <span className="text-xs font-medium text-[#0078D4] whitespace-nowrap">
                    Salvando ordem...
                  </span>
                )}
              </div>
            )}

            {reorderError && (
              <div
                role="alert"
                className="px-4 py-2.5 bg-[#FEF2F2] border-b border-[#FECACA] text-xs font-medium text-[#B91C1C]"
              >
                {reorderError}
              </div>
            )}

            {/* Catálogo */}
            {filteredSaleProducts.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-sm font-semibold text-[#333333]">
                  {activeProducts.length === 0
                    ? 'Nenhum produto ativo disponível para venda'
                    : 'Nenhum produto encontrado'}
                </p>
                <p className="text-xs text-[#707070] mt-1 max-w-sm mx-auto">
                  {activeProducts.length === 0
                    ? 'Cadastre produtos ativos na aba Produtos para selecioná-los no ponto de venda.'
                    : 'Tente outro termo de pesquisa ou selecione outra marca no filtro acima.'}
                </p>
                {activeProducts.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setSection('produtos')}
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#0078D4] hover:bg-[#106EBE] text-white text-sm font-medium transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Ir para Cadastro de Produtos
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#E1E5EA]">
                {groupedProducts.map((group) => {
                  const isCollapsed = !isSearching && Boolean(collapsedGroups[group.key]);
                  const realBrandIdx = realBrandKeysInView.indexOf(group.key);
                  const canReorderBrand =
                    isReordering &&
                    brandFilter === 'ALL' &&
                    group.key !== 'NONE' &&
                    realBrandKeysInView.length > 1;

                  return (
                    <div key={group.key}>
                      <div className="px-4 py-2.5 bg-[#FAFBFC] hover:bg-[#F5F6F8] flex items-center justify-between gap-3 transition-colors">
                        <button
                          type="button"
                          onClick={() => toggleGroupCollapsed(group.key)}
                          aria-expanded={!isCollapsed}
                          className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-4 h-4 text-[#707070] shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#707070] shrink-0" />
                          )}
                          <span className="text-xs font-semibold uppercase tracking-wider text-[#333333] truncate">
                            {group.label}
                          </span>
                          <span className="text-xs text-[#707070] font-mono-tabular shrink-0">
                            · {group.products.length}{' '}
                            {group.products.length === 1 ? 'item' : 'itens'}
                          </span>
                        </button>

                        {canReorderBrand && (
                          <div className="inline-flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={realBrandIdx <= 0 || savingOrder}
                              onClick={() => handleMoveBrand(group.key, -1)}
                              aria-label={`Mover marca ${group.label} para cima`}
                              title="Subir marca"
                              className="w-8 h-8 rounded border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={
                                realBrandIdx < 0 ||
                                realBrandIdx >= realBrandKeysInView.length - 1 ||
                                savingOrder
                              }
                              onClick={() => handleMoveBrand(group.key, 1)}
                              aria-label={`Mover marca ${group.label} para baixo`}
                              title="Descer marca"
                              className="w-8 h-8 rounded border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {!isCollapsed && renderCatalogItems(group.key, group.products)}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-4">
            <CartPanel
              items={cart}
              totalItems={cartTotals.totalItems}
              totalAmount={cartTotals.totalAmount}
              onUpdateQuantity={handleUpdateQuantity}
              onRemoveItem={handleRemoveItem}
              onClearCart={handleClearCart}
              onOpenCheckout={() => setCheckoutOpen(true)}
            />
          </div>
        </div>
      )}

      {section === 'produtos' && (
        <ProductManagement
          products={products}
          brands={brands}
          onCreateProduct={onCreateProduct}
          onUpdateProduct={onUpdateProduct}
          onToggleStatus={onToggleProductStatus}
          onDeleteProduct={onDeleteProduct}
          onReorderProducts={onReorderProducts}
        />
      )}

      {section === 'marcas' && (
        <BrandManagement
          brands={brands}
          products={products}
          onCreateBrand={onCreateBrand}
          onUpdateBrand={onUpdateBrand}
          onDeleteBrand={onDeleteBrand}
        />
      )}

      <CheckoutModal
        isOpen={checkoutOpen}
        cartItems={cart}
        totalItems={cartTotals.totalItems}
        totalAmount={cartTotals.totalAmount}
        paymentMethods={paymentMethods}
        cashRegister={cashRegister}
        onClose={() => setCheckoutOpen(false)}
        onConfirmSale={handleConfirmSale}
      />
    </div>
  );
}

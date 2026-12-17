import { FormEvent, type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  Check,
  Edit3,
  GripVertical,
  Package,
  Power,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  Brand,
  FIELD_LIMITS,
  NO_BRAND_LABEL,
  Product,
} from '../types/pos';
import { formatBRL, parseCurrencyInput } from '../utils/formatters';

interface ProductManagementProps {
  products: Product[];
  brands: Brand[];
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
  onToggleStatus: (productId: string, nextStatus: 'active' | 'inactive') => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
  onReorderProducts: (orderedProductIds: string[]) => Promise<void>;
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

export function ProductManagement({
  products,
  brands,
  onCreateProduct,
  onUpdateProduct,
  onToggleStatus,
  onDeleteProduct,
  onReorderProducts,
}: ProductManagementProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [brandFilter, setBrandFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');
  const [isReordering, setIsReordering] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [draggingProductId, setDraggingProductId] = useState<string | null>(null);
  const [dragInitialOrder, setDragInitialOrder] = useState<string[] | null>(null);
  const [previewOrderIds, setPreviewOrderIds] = useState<string[] | null>(null);
  const previewOrderRef = useRef<string[] | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [brandIdInput, setBrandIdInput] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [statusInput, setStatusInput] = useState<'active' | 'inactive'>('active');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((prod) => {
      const matchesQuery =
        !q ||
        prod.name.toLowerCase().includes(q) ||
        prod.code.toLowerCase().includes(q);
      const matchesBrand =
        brandFilter === 'ALL' ||
        (brandFilter === 'NONE' && !prod.brandId) ||
        prod.brandId === brandFilter;
      const matchesStatus =
        statusFilter === 'ALL' || prod.status === statusFilter;
      return matchesQuery && matchesBrand && matchesStatus;
    });
  }, [products, searchTerm, brandFilter, statusFilter]);

  const displayedProducts = useMemo(() => {
    if (!draggingProductId || !previewOrderIds) {
      return filteredProducts;
    }
    const byId = new Map(filteredProducts.map((p) => [p.id, p]));
    return previewOrderIds
      .map((id) => byId.get(id))
      .filter((p): p is Product => Boolean(p));
  }, [filteredProducts, draggingProductId, previewOrderIds]);

  const displayedProductIds = useMemo(
    () => displayedProducts.map((p) => p.id),
    [displayedProducts]
  );

  useEffect(() => {
    if (!draggingProductId || !dragInitialOrder) return;
    const activeId = draggingProductId;
    const initialOrder = dragInitialOrder;

    function handlePointerMove(ev: PointerEvent) {
      if (ev.clientY < 96) {
        window.scrollBy({ top: -16 });
      } else if (ev.clientY > window.innerHeight - 96) {
        window.scrollBy({ top: 16 });
      }

      const elements = document.elementsFromPoint(ev.clientX, ev.clientY);
      let targetId: string | null = null;
      for (const el of elements) {
        if (!(el instanceof HTMLElement)) continue;
        const rowId = el.dataset.manageReorderId;
        if (rowId) {
          targetId = rowId;
          break;
        }
      }

      if (!targetId || targetId === activeId) return;
      const currentOrder = previewOrderRef.current ?? initialOrder;
      const fromIdx = currentOrder.indexOf(activeId);
      const toIdx = currentOrder.indexOf(targetId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;

      const nextOrder = moveArrayItem(currentOrder, fromIdx, toIdx);
      previewOrderRef.current = nextOrder;
      setPreviewOrderIds(nextOrder);
    }

    async function handlePointerFinish() {
      const finalOrder = previewOrderRef.current;
      const changed =
        finalOrder !== null &&
        finalOrder.some((id, idx) => id !== initialOrder[idx]);

      setDraggingProductId(null);
      setDragInitialOrder(null);
      setPreviewOrderIds(null);
      previewOrderRef.current = null;

      if (changed && finalOrder) {
        setActionError(null);
        setSavingOrder(true);
        try {
          await onReorderProducts(finalOrder);
        } catch (err) {
          setActionError(
            err instanceof Error
              ? err.message
              : 'Erro ao salvar a ordem dos produtos.'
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
  }, [draggingProductId, dragInitialOrder, onReorderProducts]);

  function startRowDrag(ev: ReactPointerEvent<HTMLButtonElement>, productId: string) {
    if (savingOrder) return;
    ev.preventDefault();
    ev.stopPropagation();
    const initial = displayedProducts.map((p) => p.id);
    previewOrderRef.current = initial;
    setPreviewOrderIds(initial);
    setDragInitialOrder(initial);
    setDraggingProductId(productId);
  }

  async function handleMoveRow(fromIdx: number, toIdx: number) {
    const nextIds = moveArrayItem(displayedProductIds, fromIdx, toIdx);
    if (nextIds === displayedProductIds) return;
    setActionError(null);
    setSavingOrder(true);
    try {
      await onReorderProducts(nextIds);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Erro ao salvar a ordem dos produtos.'
      );
    } finally {
      setSavingOrder(false);
    }
  }

  function openCreateModal() {
    setEditingProduct(null);
    setNameInput('');
    setBrandIdInput('');
    setPriceInput('');
    setCodeInput('');
    setStatusInput('active');
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(product: Product) {
    setEditingProduct(product);
    setNameInput(product.name);
    setBrandIdInput(product.brandId || '');
    setPriceInput(
      product.price.toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
    setCodeInput(product.code || '');
    setStatusInput(product.status);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const cleanName = nameInput.trim();
    if (!cleanName) {
      setFormError('Informe o nome do produto.');
      return;
    }

    const parsedPrice = parseCurrencyInput(priceInput);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > FIELD_LIMITS.PRODUCT_PRICE_MAX) {
      setFormError('Informe um preço de venda maior que R$ 0,00.');
      return;
    }

    const selectedBrand = brands.find((b) => b.id === brandIdInput);
    const resolvedBrandId = selectedBrand ? selectedBrand.id : '';
    const resolvedBrandName = selectedBrand ? selectedBrand.name : NO_BRAND_LABEL;

    setSubmitting(true);
    try {
      const payload = {
        name: cleanName,
        brandId: resolvedBrandId,
        brandName: resolvedBrandName,
        price: parsedPrice,
        code: codeInput.trim(),
        status: statusInput,
      };
      if (editingProduct) {
        await onUpdateProduct(editingProduct.id, payload);
      } else {
        await onCreateProduct(payload);
      }
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Erro ao salvar produto.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(prod: Product) {
    setActionError(null);
    try {
      await onToggleStatus(prod.id, prod.status === 'active' ? 'inactive' : 'active');
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao atualizar status do produto.'
      );
    }
  }

  async function handleConfirmDelete() {
    if (!deletingProduct) return;
    setActionError(null);
    setSubmitting(true);
    try {
      await onDeleteProduct(deletingProduct.id);
      setDeletingProduct(null);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao excluir produto.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E1E5EA] rounded-lg p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#333333]">
              Cadastro de Produtos
            </h2>
            <p className="text-xs text-[#707070]">
              {products.length}{' '}
              {products.length === 1 ? 'produto cadastrado' : 'produtos cadastrados'} no catálogo
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {products.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  setIsReordering((prev) => {
                    const next = !prev;
                    if (next) setSearchTerm('');
                    return next;
                  });
                }}
                aria-pressed={isReordering}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isReordering
                    ? 'bg-[#0078D4] hover:bg-[#106EBE] text-white font-semibold shadow-sm'
                    : 'border border-[#E1E5EA] bg-white hover:bg-[#F5F6F8] text-[#525252] hover:text-[#333333] font-medium'
                }`}
              >
                {isReordering ? (
                  <>
                    <Check className="w-4 h-4" />
                    CONCLUIR ORDEM
                  </>
                ) : (
                  <>
                    <ArrowUpDown className="w-4 h-4 text-[#707070]" />
                    ORDENAR
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-md bg-[#0078D4] hover:bg-[#106EBE] text-white text-sm font-semibold transition-colors shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              + ADICIONAR PRODUTO
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-[#707070] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              disabled={isReordering}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                isReordering
                  ? 'Conclua a ordenação para pesquisar...'
                  : 'Pesquisar produto por nome ou código...'
              }
              className="w-full pl-9 pr-3 py-2 rounded-md border border-[#E1E5EA] bg-white disabled:bg-[#F5F6F8] disabled:text-[#707070] text-sm text-[#333333] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15"
            />
          </div>

          <div className="md:col-span-4">
            <select
              aria-label="Filtrar produtos por marca"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-md border border-[#E1E5EA] bg-white text-sm text-[#333333] focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15"
            >
              <option value="ALL">Todas as marcas</option>
              <option value="NONE">{NO_BRAND_LABEL}</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex items-center gap-1 p-1 bg-[#F5F6F8] rounded-md border border-[#E1E5EA]">
            {(['ALL', 'active', 'inactive'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`flex-1 px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-[#0078D4] shadow-sm'
                    : 'text-[#707070] hover:text-[#333333]'
                }`}
              >
                {st === 'ALL' ? 'Todos' : st === 'active' ? 'Ativos' : 'Inativos'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {isReordering && (
        <div className="px-4 py-2.5 rounded-md bg-[#EFF6FC] border border-[#0078D4]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-xs text-[#005A9E]">
            Segure e arraste pela alça ou use as setas para definir a ordem dos produtos. A mesma ordem fica salva automaticamente no Ponto de Venda.
          </p>
          {savingOrder && (
            <span className="text-xs font-medium text-[#0078D4] whitespace-nowrap">
              Salvando ordem...
            </span>
          )}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
        >
          {actionError}
        </div>
      )}

      <div className="bg-white border border-[#E1E5EA] rounded-lg shadow-sm overflow-hidden">
        {filteredProducts.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <div className="w-11 h-11 rounded-lg bg-[#F5F6F8] text-[#707070] flex items-center justify-center mx-auto mb-3">
              <Package className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-[#333333]">
              {products.length === 0
                ? 'Nenhum produto cadastrado'
                : 'Nenhum produto encontrado com esses filtros'}
            </p>
            <p className="text-xs text-[#707070] mt-1">
              {products.length === 0
                ? 'Clique em "+ ADICIONAR PRODUTO" para cadastrar o primeiro item da loja.'
                : 'Ajuste a pesquisa ou o filtro de marca para visualizar outros produtos.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E1E5EA] bg-[#FAFBFC] text-xs font-semibold text-[#707070]">
                  {isReordering && <th className="py-3 px-4 w-20">Ordem</th>}
                  <th className="py-3 px-4">Produto</th>
                  <th className="py-3 px-4">Marca</th>
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-4 text-right">Preço de venda</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">
                    {isReordering ? 'Mover' : 'Ações'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E5EA] text-sm">
                {displayedProducts.map((prod, idx) => {
                  const isActive = prod.status === 'active';
                  const isBeingDragged = draggingProductId === prod.id;
                  return (
                    <tr
                      key={prod.id}
                      data-manage-reorder-id={isReordering ? prod.id : undefined}
                      className={`transition-colors ${
                        isBeingDragged
                          ? 'bg-[#EFF6FC] ring-2 ring-[#0078D4] relative z-10'
                          : 'hover:bg-[#FAFBFC]'
                      }`}
                    >
                      {isReordering && (
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onPointerDown={(ev) => startRowDrag(ev, prod.id)}
                              aria-label={`Arrastar para mover ${prod.name}`}
                              title="Segure e arraste para mover"
                              className="w-8 h-8 rounded border border-[#E1E5EA] bg-[#FAFBFC] hover:bg-[#EFF6FC] text-[#707070] hover:text-[#0078D4] flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
                            >
                              <GripVertical className="w-4 h-4" />
                            </button>
                            <span className="text-xs font-mono-tabular font-semibold text-[#707070]">
                              {idx + 1}.
                            </span>
                          </div>
                        </td>
                      )}
                      <td className="py-3 px-4 font-medium text-[#333333]">
                        {prod.name}
                      </td>
                      <td className="py-3 px-4 text-[#707070]">
                        {prod.brandName || NO_BRAND_LABEL}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono-tabular text-[#707070]">
                        {prod.code || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-[#333333] font-mono-tabular">
                        {formatBRL(prod.price)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-medium ${
                            isActive ? 'text-[#16A34A]' : 'text-[#707070]'
                          }`}
                        >
                          {isActive ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {isReordering ? (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              disabled={idx === 0 || savingOrder}
                              onClick={() => handleMoveRow(idx, 0)}
                              aria-label={`Enviar ${prod.name} para o topo`}
                              title="Enviar para o primeiro lugar"
                              className="w-8 h-8 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowUpToLine className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === 0 || savingOrder}
                              onClick={() => handleMoveRow(idx, idx - 1)}
                              aria-label={`Mover ${prod.name} para cima`}
                              title="Subir"
                              className="w-8 h-8 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={
                                idx === displayedProducts.length - 1 || savingOrder
                              }
                              onClick={() => handleMoveRow(idx, idx + 1)}
                              aria-label={`Mover ${prod.name} para baixo`}
                              title="Descer"
                              className="w-8 h-8 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#EFF6FC] disabled:opacity-35 text-[#333333] hover:text-[#0078D4] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggle(prod)}
                              title={isActive ? 'Desativar produto' : 'Ativar produto'}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E1E5EA] text-xs font-medium text-[#333333] hover:bg-[#F5F6F8] transition-colors cursor-pointer"
                            >
                              <Power className="w-3.5 h-3.5 text-[#707070]" />
                              {isActive ? 'Desativar' : 'Ativar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(prod)}
                              aria-label={`Editar ${prod.name}`}
                              title="Editar produto"
                              className="p-1.5 rounded-md border border-[#E1E5EA] text-[#333333] hover:bg-[#F5F6F8] transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingProduct(prod)}
                              aria-label={`Excluir ${prod.name}`}
                              title="Excluir produto"
                              className="p-1.5 rounded-md border border-[#E1E5EA] text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white border border-[#E1E5EA] rounded-lg shadow-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E1E5EA] flex items-center justify-between">
              <h3 id="product-modal-title" className="text-base font-semibold text-[#333333]">
                {editingProduct ? 'Editar Produto' : 'Adicionar Produto'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-md text-[#707070] hover:text-[#333333] hover:bg-[#F5F6F8] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
                >
                  {formError}
                </div>
              )}

              <div>
                <label
                  htmlFor="prod-name"
                  className="block text-sm font-medium text-[#333333] mb-1"
                >
                  Nome do produto
                </label>
                <input
                  id="prod-name"
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Ex.: Fardo 510ml c/G"
                  className="w-full px-3.5 py-2.5 rounded-md border border-[#E1E5EA] text-sm text-[#333333] focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="prod-brand"
                    className="block text-sm font-medium text-[#333333] mb-1"
                  >
                    Marca / categoria
                  </label>
                  <select
                    id="prod-brand"
                    value={brandIdInput}
                    onChange={(e) => setBrandIdInput(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-md border border-[#E1E5EA] bg-white text-sm text-[#333333] focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15"
                  >
                    <option value="">{NO_BRAND_LABEL}</option>
                    {brands.map((brand) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="prod-price"
                    className="block text-sm font-medium text-[#333333] mb-1"
                  >
                    Preço de venda (R$)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#707070]">
                      R$
                    </span>
                    <input
                      id="prod-price"
                      type="text"
                      inputMode="decimal"
                      required
                      value={priceInput}
                      onChange={(e) => setPriceInput(e.target.value)}
                      placeholder="0,00"
                      className="w-full pl-10 pr-3 py-2.5 rounded-md border border-[#E1E5EA] font-mono-tabular text-sm text-[#333333] focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="prod-code"
                    className="block text-sm font-medium text-[#333333] mb-1"
                  >
                    Código ou referência (opcional)
                  </label>
                  <input
                    id="prod-code"
                    type="text"
                    maxLength={FIELD_LIMITS.PRODUCT_CODE_MAX}
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="Ex.: SKU-1024"
                    className="w-full px-3.5 py-2.5 rounded-md border border-[#E1E5EA] font-mono-tabular text-sm text-[#333333] focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#333333] mb-1">
                    Status
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setStatusInput('active')}
                      className={`py-2.5 px-3 rounded-md border text-sm font-medium transition-colors cursor-pointer ${
                        statusInput === 'active'
                          ? 'border-[#0078D4] bg-[#EFF6FC] text-[#0078D4]'
                          : 'border-[#E1E5EA] bg-white text-[#707070] hover:text-[#333333]'
                      }`}
                    >
                      Ativo
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusInput('inactive')}
                      className={`py-2.5 px-3 rounded-md border text-sm font-medium transition-colors cursor-pointer ${
                        statusInput === 'inactive'
                          ? 'border-[#0078D4] bg-[#EFF6FC] text-[#0078D4]'
                          : 'border-[#E1E5EA] bg-white text-[#707070] hover:text-[#333333]'
                      }`}
                    >
                      Inativo
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-[#E1E5EA]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={submitting}
                  className="px-4 py-2 rounded-md border border-[#E1E5EA] text-sm font-medium text-[#333333] hover:bg-[#F5F6F8] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-md bg-[#0078D4] hover:bg-[#106EBE] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  {submitting
                    ? 'Salvando...'
                    : editingProduct
                      ? 'Salvar Alterações'
                      : 'Salvar Produto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingProduct && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-[#E1E5EA] rounded-lg shadow-lg p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#333333]">
              Excluir produto
            </h3>
            <p className="text-sm text-[#707070] leading-relaxed">
              Deseja excluir o produto <strong className="text-[#333333]">{deletingProduct.name}</strong> do catálogo? Vendas já registradas anteriormente não serão alteradas.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeletingProduct(null)}
                disabled={submitting}
                className="px-4 py-2 rounded-md border border-[#E1E5EA] text-sm font-medium text-[#333333] hover:bg-[#F5F6F8] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={submitting}
                className="px-4 py-2 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {submitting ? 'Excluindo...' : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

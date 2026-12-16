import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import {
  NO_BRAND_LABEL,
  PaymentMethodName,
  ProductSalesSummary,
  Sale,
  SaleItem,
} from '../types/pos';
import { formatBRL } from '../utils/formatters';

interface ClosingReportsSectionProps {
  sales: Sale[];
  saleItemsBySaleId: Record<string, SaleItem[]>;
  productSummaries: ProductSalesSummary[];
  loadingItems: boolean;
}

const ALL_PAYMENT_OPTIONS: PaymentMethodName[] = [
  'Dinheiro',
  'Pix',
  'Débito',
  'Crédito',
  'Cheque',
  'Faturado',
  'Vale',
  'Bonificação',
];

export function ClosingReportsSection({
  sales,
  saleItemsBySaleId,
  productSummaries,
  loadingItems,
}: ClosingReportsSectionProps) {
  const [paymentFilter, setPaymentFilter] = useState<string>('ALL');
  const [saleNumberFilter, setSaleNumberFilter] = useState('');
  const [startTimeFilter, setStartTimeFilter] = useState('');
  const [endTimeFilter, setEndTimeFilter] = useState('');
  const [expandedSaleIds, setExpandedSaleIds] = useState<Record<string, boolean>>({});

  // Assign deterministic sequential display numbers (#001, #002...) based on chronological order
  const numberedSales = useMemo(() => {
    return sales.map((sale, index) => ({
      sale,
      saleNumber: `#${String(index + 1).padStart(3, '0')}`,
    }));
  }, [sales]);

  const filteredSales = useMemo(() => {
    const q = saleNumberFilter.trim().toLowerCase();
    return numberedSales.filter(({ sale, saleNumber }) => {
      if (paymentFilter !== 'ALL' && sale.paymentMethodName !== paymentFilter) {
        return false;
      }
      if (q) {
        const matchesNum = saleNumber.toLowerCase().includes(q);
        const matchesId = sale.id.toLowerCase().includes(q);
        if (!matchesNum && !matchesId) return false;
      }
      const hhmm = sale.saleTimeBrasilia.slice(0, 5);
      if (startTimeFilter && hhmm < startTimeFilter) return false;
      if (endTimeFilter && hhmm > endTimeFilter) return false;
      return true;
    });
  }, [
    numberedSales,
    paymentFilter,
    saleNumberFilter,
    startTimeFilter,
    endTimeFilter,
  ]);

  function toggleExpand(saleId: string) {
    setExpandedSaleIds((prev) => ({
      ...prev,
      [saleId]: !prev[saleId],
    }));
  }

  const totalProductsQty = useMemo(
    () => productSummaries.reduce((acc, p) => acc + p.totalQuantity, 0),
    [productSummaries]
  );
  const totalProductsAmount = useMemo(
    () => productSummaries.reduce((acc, p) => acc + p.totalAmount, 0),
    [productSummaries]
  );

  return (
    <div className="space-y-6">
      {/* 5. RELATÓRIO DETALHADO DE VENDAS DO DIA */}
      <section
        aria-labelledby="sales-report-heading"
        className="bg-white border border-[#E1E5EA] rounded-lg shadow-sm overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#E1E5EA] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2
                id="sales-report-heading"
                className="text-base font-semibold text-[#333333]"
              >
                RELATÓRIO DE VENDAS
              </h2>
              <p className="text-xs text-[#707070] font-mono-tabular">
                {filteredSales.length} de {sales.length}
              </p>
            </div>

            {sales.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const anyCollapsed = filteredSales.some(
                    ({ sale }) => !expandedSaleIds[sale.id]
                  );
                  const next: Record<string, boolean> = {};
                  if (anyCollapsed) {
                    filteredSales.forEach(({ sale }) => {
                      next[sale.id] = true;
                    });
                  }
                  setExpandedSaleIds(next);
                }}
                className="text-xs font-medium text-[#0078D4] hover:underline self-start sm:self-center cursor-pointer"
              >
                {filteredSales.some(({ sale }) => !expandedSaleIds[sale.id])
                  ? 'Expandir todas'
                  : 'Recolher todas'}
              </button>
            )}
          </div>

          {/* Filters: Forma de pagamento, Horário, Número da venda */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-1">
            <div className="lg:col-span-4 relative">
              <Search className="w-4 h-4 text-[#707070] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={saleNumberFilter}
                onChange={(e) => setSaleNumberFilter(e.target.value)}
                placeholder="Filtrar por nº da venda ou ID..."
                className="w-full pl-9 pr-3 py-2 rounded-md border border-[#E1E5EA] text-sm text-[#333333] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#0078D4]"
              />
            </div>

            <div className="lg:col-span-4">
              <select
                aria-label="Filtrar vendas por forma de pagamento"
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-[#E1E5EA] bg-white text-sm text-[#333333] focus:outline-none focus:border-[#0078D4]"
              >
                <option value="ALL">Todas as formas de pagamento</option>
                {ALL_PAYMENT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-4 grid grid-cols-2 gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="time-start" className="text-xs text-[#707070] shrink-0">
                  De:
                </label>
                <input
                  id="time-start"
                  type="time"
                  value={startTimeFilter}
                  onChange={(e) => setStartTimeFilter(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-md border border-[#E1E5EA] text-xs font-mono-tabular text-[#333333] focus:outline-none focus:border-[#0078D4]"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label htmlFor="time-end" className="text-xs text-[#707070] shrink-0">
                  Até:
                </label>
                <input
                  id="time-end"
                  type="time"
                  value={endTimeFilter}
                  onChange={(e) => setEndTimeFilter(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-md border border-[#E1E5EA] text-xs font-mono-tabular text-[#333333] focus:outline-none focus:border-[#0078D4]"
                />
              </div>
            </div>
          </div>
        </div>

        {filteredSales.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[#707070]">
            {sales.length === 0
              ? 'Nenhuma venda finalizada neste caixa até o momento.'
              : 'Nenhuma venda corresponde aos filtros selecionados.'}
          </div>
        ) : (
          <div className="divide-y divide-[#E1E5EA]">
            {filteredSales.map(({ sale, saleNumber }) => {
              const isExpanded = !!expandedSaleIds[sale.id];
              const items = saleItemsBySaleId[sale.id] || [];
              const isNonFinancial =
                sale.paymentMethodName === 'Vale' ||
                sale.paymentMethodName === 'Bonificação';

              return (
                <div key={sale.id} className="bg-white">
                  <button
                    type="button"
                    onClick={() => toggleExpand(sale.id)}
                    aria-expanded={isExpanded}
                    className="w-full px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-left hover:bg-[#FAFBFC] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-tabular text-xs font-semibold text-[#0078D4]">
                        {saleNumber}
                      </span>
                      <span className="font-mono-tabular text-xs text-[#707070]">
                        {sale.saleTimeBrasilia}
                      </span>
                      <span className="text-xs text-[#707070] truncate hidden md:inline">
                        ID: {sale.id}
                      </span>
                    </div>

                    <div className="flex items-center gap-4 ml-auto">
                      <div className="text-right sm:text-left">
                        <span className="text-xs font-medium text-[#333333]">
                          {sale.paymentMethodName}
                        </span>
                        {isNonFinancial && (
                          <span className="text-[11px] text-[#707070] ml-1.5">
                            (Controle)
                          </span>
                        )}
                      </div>

                      <span className="text-xs text-[#707070] tabular-nums hidden sm:inline">
                        {sale.totalItems} un.
                      </span>

                      <span className="text-sm font-bold text-[#333333] font-mono-tabular min-w-[90px] text-right">
                        {sale.paymentMethodName === 'Vale'
                          ? `${sale.totalItems} ${sale.totalItems === 1 ? 'vale' : 'vales'}`
                          : formatBRL(sale.totalAmount)}
                      </span>

                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-[#707070] shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#707070] shrink-0" />
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-5 pb-4 pt-1 bg-[#FAFBFC] border-t border-[#E1E5EA]">
                      {loadingItems && items.length === 0 ? (
                        <p className="text-xs text-[#707070] py-2">
                          Carregando itens da venda...
                        </p>
                      ) : items.length === 0 ? (
                        <p className="text-xs text-[#707070] py-2">
                          Nenhum item encontrado para esta venda.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-[#E1E5EA] text-[#707070]">
                                <th className="py-2 pr-3 font-semibold">Produto</th>
                                <th className="py-2 px-3 font-semibold">Marca</th>
                                <th className="py-2 px-3 font-semibold text-right">Qtd.</th>
                                <th className="py-2 px-3 font-semibold text-right">Preço unit.</th>
                                <th className="py-2 pl-3 font-semibold text-right">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E1E5EA]">
                              {items.map((item) => (
                                <tr key={item.id}>
                                  <td className="py-2 pr-3 font-medium text-[#333333]">
                                    {item.productName}
                                  </td>
                                  <td className="py-2 px-3 text-[#707070]">
                                    {item.brandName || NO_BRAND_LABEL}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono-tabular text-[#333333]">
                                    {item.quantity}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono-tabular text-[#707070]">
                                    {sale.paymentMethodName === 'Vale'
                                      ? '—'
                                      : formatBRL(item.unitPrice)}
                                  </td>
                                  <td className="py-2 pl-3 text-right font-mono-tabular font-semibold text-[#333333]">
                                    {sale.paymentMethodName === 'Vale'
                                      ? '—'
                                      : formatBRL(item.subtotal)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 6. RELATÓRIO DE PRODUTOS VENDIDOS */}
      <section
        aria-labelledby="products-summary-heading"
        className="bg-white border border-[#E1E5EA] rounded-lg shadow-sm overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#E1E5EA]">
          <h2
            id="products-summary-heading"
            className="text-base font-semibold text-[#333333]"
          >
            RESUMO DE PRODUTOS VENDIDOS
          </h2>
        </div>

        {loadingItems && productSummaries.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[#707070]">
            Consolidando quantidades de produtos vendidos...
          </div>
        ) : productSummaries.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[#707070]">
            Nenhum produto vendido neste caixa até o momento.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E1E5EA] bg-[#FAFBFC] text-xs font-semibold text-[#707070]">
                  <th className="py-3 px-4">Produto</th>
                  <th className="py-3 px-4">Marca</th>
                  <th className="py-3 px-4 text-right">Qtd. total vendida</th>
                  <th className="py-3 px-4 text-right">Valor unit. de referência</th>
                  <th className="py-3 px-4 text-right">Total vendido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E5EA] text-sm">
                {productSummaries.map((prod) => (
                  <tr key={prod.productId} className="hover:bg-[#FAFBFC] transition-colors">
                    <td className="py-3 px-4 font-medium text-[#333333]">
                      {prod.productName}
                    </td>
                    <td className="py-3 px-4 text-[#707070]">
                      {prod.brandName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#333333]">
                      {prod.totalQuantity}{' '}
                      {prod.totalQuantity === 1 ? 'unidade' : 'unidades'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-[#707070]">
                      {formatBRL(prod.referenceUnitPrice)}
                      {prod.hasVariablePrice ? ' (médio)' : ''}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#333333]">
                      {formatBRL(prod.totalAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#E1E5EA] bg-[#FAFBFC] text-sm font-semibold text-[#333333]">
                  <td colSpan={2} className="py-3 px-4">
                    Total consolidado de saída de mercadorias
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular">
                    {totalProductsQty}{' '}
                    {totalProductsQty === 1 ? 'unidade' : 'unidades'}
                  </td>
                  <td className="py-3 px-4" />
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#0078D4]">
                    {formatBRL(totalProductsAmount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

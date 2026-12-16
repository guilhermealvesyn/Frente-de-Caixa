import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  RefreshCw,
  TrendingUp,
  X,
} from 'lucide-react';
import { fetchCashClosings, fetchClosingDetail } from '../services/posService';
import { CashClosing, CashClosingDetail } from '../types/pos';
import { formatBRL, getBrasiliaDateTime } from '../utils/formatters';
import { HistoricoDetailView } from './HistoricoDetailView';

interface HistoricoWorkspaceProps {
  uid: string;
}

function getCurrentBrasiliaMonth(): string {
  const { dateStr } = getBrasiliaDateTime();
  const [, mm = '01', yyyy = '2026'] = dateStr.split('/');
  return `${yyyy}-${mm}`;
}

function closingDateBrToIso(dateBr: string): string {
  const [dd = '', mm = '', yyyy = ''] = (dateBr || '').split('/');
  if (!dd || !mm || !yyyy) return '';
  return `${yyyy}-${mm}-${dd}`;
}

export function HistoricoWorkspace({ uid }: HistoricoWorkspaceProps) {
  const currentMonth = useMemo(() => getCurrentBrasiliaMonth(), []);

  const [closings, setClosings] = useState<CashClosing[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Month filter defaults strictly to current month; empty string means all months
  const [monthFilter, setMonthFilter] = useState<string>(currentMonth);
  const [specificDateFilter, setSpecificDateFilter] = useState<string>('');

  const [selectedClosing, setSelectedClosing] = useState<CashClosing | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, CashClosingDetail>>({});
  const detailCacheRef = useRef<Record<string, CashClosingDetail>>({});
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadClosings = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const data = await fetchCashClosings(uid);
      setClosings(data);
    } catch (error) {
      setListError(
        error instanceof Error
          ? error.message
          : 'Erro ao carregar os caixas fechados.'
      );
    } finally {
      setLoadingList(false);
    }
  }, [uid]);

  useEffect(() => {
    loadClosings();
  }, [loadClosings]);

  const loadDetailForClosing = useCallback(
    async (closing: CashClosing, forceRefresh = false) => {
      if (!forceRefresh && detailCacheRef.current[closing.id]) {
        setDetailError(null);
        return;
      }
      setLoadingDetail(true);
      setDetailError(null);
      try {
        const loaded = await fetchClosingDetail(uid, closing);
        detailCacheRef.current = {
          ...detailCacheRef.current,
          [closing.id]: loaded,
        };
        setDetailCache(detailCacheRef.current);
      } catch (error) {
        setDetailError(
          error instanceof Error
            ? error.message
            : 'Erro ao carregar detalhes do fechamento.'
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [uid]
  );

  function handleSelectClosing(closing: CashClosing) {
    setSelectedClosing(closing);
    loadDetailForClosing(closing);
  }

  function handleSpecificDateChange(isoDate: string) {
    setSpecificDateFilter(isoDate);
    if (isoDate) {
      setMonthFilter(isoDate.slice(0, 7));
    }
  }

  const filteredClosings = useMemo(() => {
    return closings.filter((c) => {
      const isoDate = closingDateBrToIso(c.closingDateBrasilia);
      if (specificDateFilter) {
        return isoDate === specificDateFilter;
      }
      if (monthFilter) {
        return isoDate.startsWith(monthFilter);
      }
      return true;
    });
  }, [closings, monthFilter, specificDateFilter]);

  const periodTotalRevenue = useMemo(
    () =>
      filteredClosings.reduce((acc, c) => acc + c.totalSalesRevenue, 0),
    [filteredClosings]
  );

  if (selectedClosing) {
    return (
      <HistoricoDetailView
        closing={selectedClosing}
        detail={detailCache[selectedClosing.id] ?? null}
        loading={loadingDetail}
        error={detailError}
        onRetry={() => loadDetailForClosing(selectedClosing, true)}
        onBack={() => setSelectedClosing(null)}
      />
    );
  }

  return (
    <div className="space-y-5 pb-8">
      {/* Cabeçalho e Filtros */}
      <div className="bg-white border border-[#E1E5EA] rounded-lg p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-[#EFF6FC] text-[#0078D4] flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-[#333333]">
                Histórico de Caixas Fechados
              </h1>
              <p className="text-xs text-[#707070] font-mono-tabular">
                {filteredClosings.length}{' '}
                {filteredClosings.length === 1 ? 'fechamento encontrado' : 'fechamentos encontrados'}
                {filteredClosings.length > 0 &&
                  ` · Total vendido no período: ${formatBRL(periodTotalRevenue)}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadClosings}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#F5F6F8] disabled:opacity-50 text-xs font-medium text-[#333333] transition-colors self-start sm:self-center cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>

        {/* Filtros por Mês e Data Específica */}
        <div className="pt-3 border-t border-[#E1E5EA] grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5 space-y-1">
            <label
              htmlFor="history-month-filter"
              className="block text-xs font-medium text-[#333333]"
            >
              Filtrar por mês
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Calendar className="w-4 h-4 text-[#707070] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="history-month-filter"
                  type="month"
                  value={monthFilter}
                  onChange={(e) => {
                    setMonthFilter(e.target.value);
                    setSpecificDateFilter('');
                  }}
                  className="w-full pl-9 pr-3 py-2 rounded-md border border-[#E1E5EA] bg-white text-sm font-mono-tabular text-[#333333] focus:outline-none focus:border-[#0078D4]"
                />
              </div>
              {monthFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setMonthFilter('');
                    setSpecificDateFilter('');
                  }}
                  className="px-3 py-2 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#F5F6F8] text-xs font-medium text-[#707070] hover:text-[#333333] whitespace-nowrap cursor-pointer"
                >
                  Todos os meses
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMonthFilter(currentMonth);
                    setSpecificDateFilter('');
                  }}
                  className="px-3 py-2 rounded-md border border-[#0078D4]/40 bg-[#EFF6FC] text-xs font-medium text-[#0078D4] whitespace-nowrap cursor-pointer"
                >
                  Mês vigente
                </button>
              )}
            </div>
          </div>

          <div className="md:col-span-5 space-y-1">
            <label
              htmlFor="history-date-filter"
              className="block text-xs font-medium text-[#333333]"
            >
              Filtrar por data específica
            </label>
            <div className="flex items-center gap-2">
              <input
                id="history-date-filter"
                type="date"
                value={specificDateFilter}
                onChange={(e) => handleSpecificDateChange(e.target.value)}
                className="flex-1 px-3 py-2 rounded-md border border-[#E1E5EA] bg-white text-sm font-mono-tabular text-[#333333] focus:outline-none focus:border-[#0078D4]"
              />
              {specificDateFilter && (
                <button
                  type="button"
                  onClick={() => setSpecificDateFilter('')}
                  aria-label="Limpar filtro de data específica"
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#F5F6F8] text-xs font-medium text-[#707070] hover:text-[#333333] whitespace-nowrap cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Limpar
                </button>
              )}
            </div>
          </div>

          <div className="md:col-span-2 flex justify-end">
            {(monthFilter !== currentMonth || specificDateFilter !== '') && (
              <button
                type="button"
                onClick={() => {
                  setMonthFilter(currentMonth);
                  setSpecificDateFilter('');
                }}
                className="w-full md:w-auto px-3 py-2 rounded-md border border-[#E1E5EA] bg-[#FAFBFC] hover:bg-[#F5F6F8] text-xs font-medium text-[#333333] whitespace-nowrap cursor-pointer"
              >
                Restaurar padrão
              </button>
            )}
          </div>
        </div>
      </div>

      {listError && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-4 py-3 text-xs text-[#B91C1C]"
        >
          {listError}
        </div>
      )}

      {/* Lista de Caixas Fechados Catalogados por Data */}
      <div className="bg-white border border-[#E1E5EA] rounded-lg shadow-sm overflow-hidden">
        {loadingList ? (
          <div className="divide-y divide-[#E1E5EA]">
            {[1, 2, 3].map((row) => (
              <div key={row} className="px-5 py-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-2">
                  <div className="h-4 w-44 bg-[#F5F6F8] rounded" />
                  <div className="h-3 w-64 bg-[#F5F6F8] rounded" />
                </div>
                <div className="h-5 w-28 bg-[#F5F6F8] rounded" />
              </div>
            ))}
          </div>
        ) : filteredClosings.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className="text-sm font-medium text-[#333333]">
              Nenhum caixa fechado encontrado para o filtro selecionado.
            </p>
            <p className="text-xs text-[#707070]">
              Os caixas encerrados na aba Fechamento passam a aparecer aqui organizados por data.
            </p>
            {(monthFilter || specificDateFilter) && (
              <button
                type="button"
                onClick={() => {
                  setMonthFilter('');
                  setSpecificDateFilter('');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-[#E1E5EA] bg-white hover:bg-[#F5F6F8] text-xs font-semibold text-[#0078D4] cursor-pointer"
              >
                Exibir todos os fechamentos
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E1E5EA] bg-[#FAFBFC] text-xs font-semibold text-[#707070]">
                  <th className="py-3 px-5">Data e Horário</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4 text-right">Vendas</th>
                  <th className="py-3 px-4 text-right">Total vendido</th>
                  <th className="py-3 px-4 text-right">Dinheiro contado</th>
                  <th className="py-3 px-4">Conferência</th>
                  <th className="py-3 px-5 text-right">Síntese</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E5EA] text-sm">
                {filteredClosings.map((closing) => (
                  <tr
                    key={closing.id}
                    onClick={() => handleSelectClosing(closing)}
                    className="hover:bg-[#EFF6FC]/50 transition-colors cursor-pointer group"
                  >
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <div className="font-semibold text-[#333333] font-mono-tabular">
                        {closing.closingDateBrasilia}
                      </div>
                      <div className="text-xs text-[#707070] font-mono-tabular">
                        Fechado às {closing.closingTimeBrasilia}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#333333]">
                        {closing.responsibleName}
                      </div>
                      <div className="text-xs text-[#707070] font-mono-tabular">
                        Abertura: {closing.openedAtFormatted}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-tabular text-[#333333] whitespace-nowrap">
                      {closing.totalSalesCount}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#333333] whitespace-nowrap">
                      {formatBRL(closing.totalSalesRevenue)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#0078D4] whitespace-nowrap">
                      {formatBRL(closing.countedCashBalance)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        {closing.differenceStatus === 'CAIXA CONFERIDO' && (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
                            <span className="text-[#16A34A]">Conferido</span>
                          </>
                        )}
                        {closing.differenceStatus === 'SOBRA DE CAIXA' && (
                          <>
                            <TrendingUp className="w-3.5 h-3.5 text-[#0078D4]" />
                            <span className="text-[#0078D4] font-mono-tabular">
                              Sobra ({formatBRL(closing.differenceAmount)})
                            </span>
                          </>
                        )}
                        {closing.differenceStatus === 'FALTA DE CAIXA' && (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626]" />
                            <span className="text-[#DC2626] font-mono-tabular">
                              Falta ({formatBRL(Math.abs(closing.differenceAmount))})
                            </span>
                          </>
                        )}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0078D4] group-hover:translate-x-0.5 transition-transform">
                        Abrir
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

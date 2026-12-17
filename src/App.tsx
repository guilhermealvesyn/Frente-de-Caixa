import { useEffect, useRef, useState } from 'react';
import {
  Calculator,
  Clock,
  Download,
  MonitorCheck,
  ShoppingCart,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExportarDadosWorkspace } from './components/ExportarDadosWorkspace';
import { FechamentoWorkspace } from './components/FechamentoWorkspace';
import { HistoricoWorkspace } from './components/HistoricoWorkspace';
import { OpenRegisterScreen } from './components/OpenRegisterScreen';
import { VendaWorkspace } from './components/VendaWorkspace';
import {
  closeCashRegister,
  createBrand,
  createCashMovement,
  createProduct,
  deleteBrand,
  deleteCashMovement,
  deleteProduct,
  ensurePaymentMethods,
  fetchOpenCashRegister,
  fetchSaleItemsForSales,
  finalizeSale,
  openCashRegister,
  reorderBrands,
  reorderProducts,
  subscribeBrands,
  subscribeCashMovementAudits,
  subscribeCashMovements,
  subscribeProducts,
  subscribeRegisterSales,
  toggleProductStatus,
  updateBrand,
  updateProduct,
} from './services/posService';
import {
  Brand,
  CartItem,
  CashClosing,
  CashMovement,
  CashMovementAudit,
  CashRegister,
  MainTab,
  PaymentMethod,
  Product,
  Sale,
  SaleItem,
} from './types/pos';
import { formatBRL } from './utils/formatters';

const LOCAL_OPERATOR_ID = 'local_pdv';

function PosApplication() {
  const [initializingSession, setInitializingSession] = useState(true);
  const [cashRegister, setCashRegister] = useState<CashRegister | null>(null);
  const [lastClosing, setLastClosing] = useState<CashClosing | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [registerSales, setRegisterSales] = useState<Sale[]>([]);
  const [saleItemsBySaleId, setSaleItemsBySaleId] = useState<Record<string, SaleItem[]>>({});
  const [loadingSaleItems, setLoadingSaleItems] = useState(false);
  const saleItemsCacheRef = useRef<Record<string, SaleItem[]>>({});
  const [cashMovements, setCashMovements] = useState<CashMovement[]>([]);
  const [cashAudits, setCashAudits] = useState<CashMovementAudit[]>([]);

  const [activeTab, setActiveTab] = useState<MainTab>('venda');
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function bootstrapLocalSession() {
      setInitializingSession(true);
      setSessionError(null);
      try {
        const [openReg, methods] = await Promise.all([
          fetchOpenCashRegister(LOCAL_OPERATOR_ID),
          ensurePaymentMethods(LOCAL_OPERATOR_ID),
        ]);
        if (!cancelled) {
          setCashRegister(openReg);
          setPaymentMethods(methods);
        }
      } catch (error) {
        if (!cancelled) {
          setSessionError(
            error instanceof Error
              ? error.message
              : 'Erro ao carregar dados iniciais do caixa.'
          );
        }
      } finally {
        if (!cancelled) {
          setInitializingSession(false);
        }
      }
    }

    bootstrapLocalSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const openRegisterId = cashRegister?.id || null;
  useEffect(() => {
    if (!openRegisterId) {
      setRegisterSales([]);
      setSaleItemsBySaleId({});
      saleItemsCacheRef.current = {};
      setCashMovements([]);
      setCashAudits([]);
      return;
    }
    const unsubBrands = subscribeBrands(LOCAL_OPERATOR_ID, setBrands);
    const unsubProducts = subscribeProducts(LOCAL_OPERATOR_ID, setProducts);
    const unsubSales = subscribeRegisterSales(
      LOCAL_OPERATOR_ID,
      openRegisterId,
      setRegisterSales
    );
    const unsubMovements = subscribeCashMovements(
      LOCAL_OPERATOR_ID,
      openRegisterId,
      setCashMovements
    );
    const unsubAudits = subscribeCashMovementAudits(
      LOCAL_OPERATOR_ID,
      openRegisterId,
      setCashAudits
    );
    return () => {
      unsubBrands();
      unsubProducts();
      unsubSales();
      unsubMovements();
      unsubAudits();
    };
  }, [openRegisterId]);

  useEffect(() => {
    if (!openRegisterId || registerSales.length === 0) return;
    const pendingIds = registerSales
      .filter((s) => !saleItemsCacheRef.current[s.id])
      .map((s) => s.id);
    if (pendingIds.length === 0) return;

    let cancelled = false;
    setLoadingSaleItems(true);
    fetchSaleItemsForSales(LOCAL_OPERATOR_ID, pendingIds, saleItemsCacheRef.current)
      .then((updatedMap) => {
        if (!cancelled) {
          saleItemsCacheRef.current = updatedMap;
          setSaleItemsBySaleId(updatedMap);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          console.error('Erro ao carregar itens das vendas:', error);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSaleItems(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [openRegisterId, registerSales]);

  async function handleOpenRegister(data: {
    initialBalance: number;
    responsibleName: string;
    notes: string;
  }) {
    const created = await openCashRegister(LOCAL_OPERATOR_ID, data);
    setLastClosing(null);
    setCashRegister(created);
    setActiveTab('venda');
  }

  if (initializingSession) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
        <div className="bg-white border border-[#E1E5EA] rounded-lg px-8 py-6 shadow-sm text-center space-y-2">
          <div className="w-10 h-10 rounded-md bg-[#EFF6FC] text-[#0078D4] flex items-center justify-center mx-auto">
            <MonitorCheck className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[#333333]">Frente de Caixa</p>
          <p className="text-xs text-[#707070]">Carregando ambiente local do PDV...</p>
        </div>
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-[#E1E5EA] rounded-lg p-6 shadow-sm space-y-4">
          <h1 className="text-base font-semibold text-[#333333]">
            Erro ao inicializar sessão
          </h1>
          <p className="text-sm text-[#707070] break-words">{sessionError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-md bg-[#0078D4] hover:bg-[#106EBE] text-white text-sm font-medium cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!cashRegister) {
    return (
      <OpenRegisterScreen
        lastClosing={lastClosing}
        onOpenRegister={handleOpenRegister}
      />
    );
  }

  const navTabs: { id: MainTab; label: string; icon: typeof ShoppingCart }[] = [
    { id: 'venda', label: 'VENDA', icon: ShoppingCart },
    { id: 'fechamento', label: 'FECHAMENTO', icon: Calculator },
    { id: 'historico', label: 'HISTÓRICO', icon: Clock },
    { id: 'exportar', label: 'EXPORTAR DADOS', icon: Download },
  ];

  return (
    <div className="min-h-screen bg-[#F5F6F8] flex flex-col">
      <header className="bg-white border-b border-[#E1E5EA] sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <div className="w-8 h-8 rounded-md bg-[#0078D4] text-white flex items-center justify-center">
              <MonitorCheck className="w-4 h-4" />
            </div>
            <span className="text-base font-semibold text-[#333333] tracking-tight">
              Frente de Caixa
            </span>
          </div>

          <nav
            aria-label="Navegação principal do sistema"
            className="hidden md:flex items-center gap-1"
          >
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#EFF6FC] text-[#0078D4]'
                      : 'text-[#707070] hover:text-[#333333] hover:bg-[#F5F6F8]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 text-xs text-[#707070] min-w-0">
            <span className="font-medium text-[#333333] truncate max-w-[160px]">
              {cashRegister.responsibleName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular whitespace-nowrap">
              Inicial: {formatBRL(cashRegister.initialBalance)}
            </span>
          </div>
        </div>

        <nav
          aria-label="Navegação principal móvel"
          className="md:hidden border-t border-[#E1E5EA] px-3 py-1.5 flex items-center gap-1 overflow-x-auto bg-white"
        >
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#EFF6FC] text-[#0078D4]'
                    : 'text-[#707070] hover:text-[#333333]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        {activeTab === 'venda' && (
          <VendaWorkspace
            products={products}
            brands={brands}
            paymentMethods={paymentMethods}
            cashRegister={cashRegister}
            onCreateBrand={async (name) => {
              await createBrand(LOCAL_OPERATOR_ID, name);
            }}
            onUpdateBrand={async (brandId, newName) => {
              await updateBrand(LOCAL_OPERATOR_ID, brandId, newName, products);
            }}
            onDeleteBrand={async (brandId) => {
              await deleteBrand(LOCAL_OPERATOR_ID, brandId, products);
            }}
            onCreateProduct={async (input) => {
              await createProduct(LOCAL_OPERATOR_ID, input);
            }}
            onUpdateProduct={async (productId, input) => {
              await updateProduct(productId, input);
            }}
            onToggleProductStatus={async (productId, nextStatus) => {
              await toggleProductStatus(productId, nextStatus);
            }}
            onDeleteProduct={async (productId) => {
              await deleteProduct(productId);
            }}
            onReorderProducts={async (orderedProductIds) => {
              await reorderProducts(orderedProductIds);
            }}
            onReorderBrands={async (orderedBrandIds) => {
              await reorderBrands(orderedBrandIds);
            }}
            onFinalizeSale={async (
              cartItems: CartItem[],
              paymentMethod: PaymentMethod
            ) => {
              const receipt = await finalizeSale(
                LOCAL_OPERATOR_ID,
                cashRegister,
                cartItems,
                paymentMethod
              );
              const cachedItems: SaleItem[] = receipt.items.map((item, idx) => ({
                id: `local_${idx}_${item.productId}`,
                ownerId: LOCAL_OPERATOR_ID,
                saleId: receipt.saleId,
                productId: item.productId,
                productName: item.productName,
                brandName: item.brandName,
                productCode: item.productCode,
                unitPrice: item.unitPrice,
                quantity: item.quantity,
                subtotal: item.subtotal,
              }));
              const nextMap = {
                ...saleItemsCacheRef.current,
                [receipt.saleId]: cachedItems,
              };
              saleItemsCacheRef.current = nextMap;
              setSaleItemsBySaleId(nextMap);
              return receipt;
            }}
          />
        )}

        {activeTab === 'fechamento' && (
          <FechamentoWorkspace
            cashRegister={cashRegister}
            sales={registerSales}
            saleItemsBySaleId={saleItemsBySaleId}
            loadingSaleItems={loadingSaleItems}
            movements={cashMovements}
            audits={cashAudits}
            onCreateMovement={async (input) => {
              await createCashMovement(LOCAL_OPERATOR_ID, cashRegister, input);
            }}
            onDeleteMovement={async (movement, auditReason) => {
              await deleteCashMovement(
                LOCAL_OPERATOR_ID,
                cashRegister,
                movement,
                auditReason
              );
            }}
            onCloseRegister={async (
              totals,
              productSummaries,
              countedCashBalance,
              differenceNotes
            ) => {
              const closing = await closeCashRegister(
                LOCAL_OPERATOR_ID,
                cashRegister,
                totals,
                productSummaries,
                countedCashBalance,
                differenceNotes
              );
              setLastClosing(closing);
              setCashRegister(null);
            }}
          />
        )}

        {activeTab === 'historico' && (
          <HistoricoWorkspace uid={LOCAL_OPERATOR_ID} />
        )}

        {activeTab === 'exportar' && (
          <ExportarDadosWorkspace uid={LOCAL_OPERATOR_ID} />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PosApplication />
    </ErrorBoundary>
  );
}

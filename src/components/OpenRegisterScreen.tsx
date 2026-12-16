import { FormEvent, useState } from 'react';
import { CheckCircle2, DollarSign, FileText, MonitorCheck, UserCheck } from 'lucide-react';
import { CashClosing, FIELD_LIMITS } from '../types/pos';
import { formatBRL, parseCurrencyInput } from '../utils/formatters';

interface OpenRegisterScreenProps {
  lastClosing?: CashClosing | null;
  onOpenRegister: (data: {
    initialBalance: number;
    responsibleName: string;
    notes: string;
  }) => Promise<void>;
}

export function OpenRegisterScreen({
  lastClosing,
  onOpenRegister,
}: OpenRegisterScreenProps) {
  const [balanceInput, setBalanceInput] = useState('0,00');
  const [responsibleName, setResponsibleName] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedBalance = parseCurrencyInput(balanceInput);
  const previewBalance = Number.isFinite(parsedBalance) && parsedBalance >= 0 ? parsedBalance : 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const value = parseCurrencyInput(balanceInput);
    if (!Number.isFinite(value) || value < 0 || value > FIELD_LIMITS.INITIAL_BALANCE_MAX) {
      setErrorMsg('Informe um valor inicial válido (ex: 150,00 ou 0,00).');
      return;
    }

    const cleanResp = responsibleName.trim();
    if (cleanResp.length < FIELD_LIMITS.RESPONSIBLE_MIN) {
      setErrorMsg('Informe o nome completo do responsável pelo caixa aberto no dia.');
      return;
    }

    setSubmitting(true);
    try {
      await onOpenRegister({
        initialBalance: value,
        responsibleName: cleanResp,
        notes: notes.trim(),
      });
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'Erro ao abrir o caixa. Tente novamente.'
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F6F8] flex flex-col">
      <header className="bg-white border-b border-[#E1E5EA] px-6 py-3.5 flex items-center justify-between gap-6">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-md bg-[#0078D4] text-white flex items-center justify-center">
            <MonitorCheck className="w-4 h-4" />
          </div>
          <span className="text-base font-semibold text-[#333333] tracking-tight">
            Frente de Caixa
          </span>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 gap-4">
        {lastClosing && (
          <div
            role="status"
            className="w-full max-w-lg bg-white border border-[#16A34A]/40 rounded-lg p-4 shadow-sm flex items-start gap-3"
          >
            <div className="w-8 h-8 rounded-md bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-[#333333]">
                Caixa anterior encerrado e salvo ({lastClosing.differenceStatus})
              </p>
              <p className="text-[#707070] font-mono-tabular">
                Fechamento: {lastClosing.closingDateBrasilia} {lastClosing.closingTimeBrasilia} · Contado:{' '}
                {formatBRL(lastClosing.countedCashBalance)} · Esperado:{' '}
                {formatBRL(lastClosing.expectedCashBalance)}
              </p>
            </div>
          </div>
        )}

        <div className="w-full max-w-lg bg-white border border-[#E1E5EA] rounded-lg shadow-sm overflow-hidden">
          <div className="px-6 py-5 border-b border-[#E1E5EA]">
            <h1 className="text-xl font-semibold text-[#333333]">
              Abertura do Caixa
            </h1>
            <p className="text-sm text-[#707070] mt-1">
              Informe o saldo inicial de troco e o responsável para iniciar o expediente de vendas.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
              >
                {errorMsg}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="initial-balance"
                  className="text-sm font-medium text-[#333333]"
                >
                  Valor inicial do caixa
                </label>
                <span className="text-xs font-mono-tabular text-[#707070]">
                  Saldo registrado: {formatBRL(previewBalance)}
                </span>
              </div>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-[#707070] select-none">
                  R$
                </span>
                <input
                  id="initial-balance"
                  type="text"
                  inputMode="decimal"
                  required
                  value={balanceInput}
                  onChange={(e) => setBalanceInput(e.target.value)}
                  onBlur={() => {
                    const parsed = parseCurrencyInput(balanceInput);
                    if (Number.isFinite(parsed) && parsed >= 0) {
                      setBalanceInput(
                        parsed.toLocaleString('pt-BR', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })
                      );
                    }
                  }}
                  placeholder="0,00"
                  className="w-full pl-11 pr-4 py-2.5 rounded-md border border-[#E1E5EA] bg-white text-[#333333] font-mono-tabular text-base font-medium focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15 transition-colors"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="responsible-name"
                className="block text-sm font-medium text-[#333333] mb-1.5"
              >
                Responsável pelo caixa
              </label>
              <div className="relative">
                <UserCheck className="w-4 h-4 text-[#707070] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="responsible-name"
                  type="text"
                  required
                  minLength={FIELD_LIMITS.RESPONSIBLE_MIN}
                  maxLength={FIELD_LIMITS.RESPONSIBLE_MAX}
                  value={responsibleName}
                  onChange={(e) => setResponsibleName(e.target.value)}
                  placeholder="Nome do operador responsável no dia"
                  className="w-full pl-10 pr-4 py-2.5 rounded-md border border-[#E1E5EA] bg-white text-sm text-[#333333] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15 transition-colors"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="register-notes"
                  className="text-sm font-medium text-[#333333]"
                >
                  Observações (opcional)
                </label>
                <span className="text-xs text-[#707070] tabular-nums">
                  {notes.length}/{FIELD_LIMITS.NOTES_MAX}
                </span>
              </div>
              <div className="relative">
                <FileText className="w-4 h-4 text-[#707070] absolute left-3.5 top-3 pointer-events-none" />
                <textarea
                  id="register-notes"
                  rows={3}
                  maxLength={FIELD_LIMITS.NOTES_MAX}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: Troco em cédulas de R$ 10,00 e moedas para abertura da loja."
                  className="w-full pl-10 pr-4 py-2.5 rounded-md border border-[#E1E5EA] bg-white text-sm text-[#333333] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#0078D4] focus:ring-2 focus:ring-[#0078D4]/15 transition-colors resize-none"
                />
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md bg-[#0078D4] hover:bg-[#106EBE] disabled:opacity-60 text-white text-sm font-semibold tracking-wide transition-colors shadow-sm cursor-pointer"
              >
                <DollarSign className="w-4 h-4" />
                {submitting ? 'ABRINDO CAIXA...' : 'ABRIR CAIXA'}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}

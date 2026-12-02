import React, {useState} from 'react';
import {Download, Smartphone, CheckCircle2, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuideModal(true);
    }
  };

  return (
    <>
      <button
        onClick={handleInstallClick}
        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 font-semibold text-xs flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
        title="Instalar aplicativo FortalSurf na tela inicial"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Instalar App</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#faf7f2] dark:bg-[#202226] border border-[#dcd3c2] dark:border-zinc-800 p-6 shadow-2xl text-zinc-900 dark:text-zinc-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#ebe4d5] dark:bg-zinc-800 border border-[#dcd3c2] dark:border-zinc-700 flex items-center justify-center text-teal-700 dark:text-teal-400 shrink-0">
                  <Smartphone className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-zinc-900 dark:text-white">
                    Instalar FortalSurf (PWA)
                  </h3>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    Acesse direto da tela inicial, mesmo offline
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowGuideModal(false)}
                className="min-h-[40px] min-w-[40px] rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-[#ebe4d5] dark:hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-sm text-zinc-700 dark:text-zinc-300">
              {isIOS ? (
                <div className="rounded-xl bg-[#f1eadc] dark:bg-[#18191c] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-2.5">
                  <p className="font-semibold text-teal-800 dark:text-teal-300">
                    No iPhone ou iPad (Safari):
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                    <li>
                      Toque no ícone <strong>Compartilhar</strong> na barra do
                      Safari.
                    </li>
                    <li>
                      Role as opções e selecione{' '}
                      <strong>Adicionar à Tela de Início</strong>.
                    </li>
                    <li>
                      Confirme em <strong>Adicionar</strong> para abrir como
                      aplicativo nativo.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-xl bg-[#f1eadc] dark:bg-[#18191c] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-2.5">
                  <p className="font-semibold text-teal-800 dark:text-teal-300">
                    No Android, Chrome ou Edge:
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                    <li>
                      Clique no ícone de <strong>Instalar aplicativo</strong> na
                      barra de endereço ou no menu do navegador (⋮).
                    </li>
                    <li>
                      Selecione <strong>Instalar aplicativo</strong> ou{' '}
                      <strong>Adicionar à tela inicial</strong>.
                    </li>
                    <li>
                      Caso esteja visualizando dentro de uma janela embutida,
                      abra o app em nova guia para liberar o instalador nativo.
                    </li>
                  </ol>
                </div>
              )}

              <div className="flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-600/10 dark:bg-emerald-950/40 border border-emerald-600/30 dark:border-emerald-800/40 rounded-xl px-3.5 py-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Inclui cache offline automático da última previsão consultada.
                </span>
              </div>
            </div>

            <button
              onClick={() => setShowGuideModal(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
};

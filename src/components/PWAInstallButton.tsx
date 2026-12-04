import React, {useState} from 'react';
import {Download, X} from 'lucide-react';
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
        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 font-medium text-xs flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        title="Instalar aplicativo FortalSurf na tela inicial"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Instalar App</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-[#faf7f2] dark:bg-[#22252a] border border-[#ded6c6] dark:border-zinc-800 p-6 shadow-xl text-zinc-900 dark:text-zinc-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#ded6c6] dark:border-zinc-800 pb-4">
              <div>
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Instalar FortalSurf (PWA)
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Acesse direto da tela inicial, mesmo offline
                </p>
              </div>
              <button
                onClick={() => setShowGuideModal(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-[#f0eae0] dark:hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-zinc-700 dark:text-zinc-300">
              {isIOS ? (
                <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-2">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    No iPhone ou iPad (Safari):
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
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
                <div className="rounded-lg bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 p-4 space-y-2">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    No Android, Chrome ou Edge:
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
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

              <div className="text-xs text-zinc-500 dark:text-zinc-400 bg-[#f2ede4] dark:bg-[#1a1c20] border border-[#dcd3c2] dark:border-zinc-800 rounded-lg px-3.5 py-2.5">
                Inclui cache offline automático da última previsão consultada.
              </div>
            </div>

            <button
              onClick={() => setShowGuideModal(false)}
              className="mt-5 w-full min-h-[42px] rounded-lg bg-zinc-900 hover:bg-zinc-800 text-[#faf7f2] dark:bg-zinc-200 dark:hover:bg-white dark:text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
};

import React, { useEffect, useState } from 'react';
import { getStoreById, updateStore } from '../../services/stores';
import Card, { CardHeader, CardTitle, CardBody, CardFooter } from '../design-system/components/ui/Card';
import Button from '../design-system/components/ui/Button';
import PageHeader from '../design-system/components/layout/PageHeader';
import Skeleton from '../design-system/components/ui/Skeleton';
import Alert from '../design-system/components/ui/Alert';
import { ArrowLeft } from 'lucide-react';

const PAGE_OPTIONS = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'produtos', label: 'Produtos' },
  { key: 'pedidos', label: 'Pedidos' },
  { key: 'pdv', label: 'PDV' },
  { key: 'clientes', label: 'Clientes' },
  { key: 'compras', label: 'Compras' },
  { key: 'relatorios', label: 'Relatórios' },
  { key: 'configuracoes', label: 'Configurações' },
  { key: 'delivery', label: 'Delivery' },
  { key: 'suporte', label: 'Suporte' },
  { key: 'faturamento', label: 'Faturamento' },
  { key: 'planos', label: 'Planos' },
  { key: 'usuarios', label: 'Usuários' },
  { key: 'fiscal', label: 'Notas Fiscais' },
  { key: 'infinitepay', label: 'InfinitePay' },
  { key: 'motoboys', label: 'Entregadores' },
];

export default function AdminStoreSettings({ storeId, onBack, onExit }) {
  const [store, setStore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const s = await getStoreById(storeId);
        if (active) {
          setStore(s);
          const current = (s && s.allowedPages) || {};
          const initial = {};
          PAGE_OPTIONS.forEach((opt) => {
            initial[opt.key] = current[opt.key] !== false;
          });
          setAllowed(initial);
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [storeId]);

  const toggle = (key) => {
    setAllowed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const save = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await updateStore(storeId, { allowedPages: allowed });
      setFeedback({ type: 'success', message: 'Configurações da loja salvas com sucesso!' });
      setTimeout(() => setFeedback(null), 3000);
    } catch (e) {
      console.error(e);
      setFeedback({ type: 'danger', message: 'Erro ao salvar configurações da loja.' });
    } finally {
      setSaving(false);
    }
  };

  const handleBack = onExit || onBack;

  return (
    <div className="space-y-6">
      <PageHeader
        title={store ? `Configurações de ${store.name || 'Loja'}` : 'Configurações da Loja'}
        description="Controle quais módulos e páginas aparecem na barra lateral desta loja."
        action={
          handleBack && (
            <Button variant="secondary" onClick={handleBack} leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Voltar
            </Button>
          )
        }
      />

      {feedback && (
        <Alert variant={feedback.type} dismissible onDismiss={() => setFeedback(null)}>
          {feedback.message}
        </Alert>
      )}

      {loading ? (
        <Card>
          <CardBody className="space-y-4">
            <Skeleton className="h-6 w-48" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Páginas e Módulos Exibidos</CardTitle>
          </CardHeader>
          <CardBody>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {PAGE_OPTIONS.map((opt) => {
                const isActive = allowed[opt.key] !== false;
                return (
                  <div
                    key={opt.key}
                    onClick={() => toggle(opt.key)}
                    className="flex items-center justify-between p-3 border border-gray-200 dark:border-gray-700 rounded-lg cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-750 transition-colors"
                  >
                    <span className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate pr-3">
                      {opt.label}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(opt.key);
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        isActive ? 'bg-[#00a65a]' : 'bg-gray-300 dark:bg-gray-600'
                      }`}
                      aria-pressed={isActive}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform shadow ${
                          isActive ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </CardBody>
          <CardFooter className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            {handleBack && (
              <Button variant="secondary" onClick={handleBack}>
                Voltar
              </Button>
            )}
            <Button variant="primary" onClick={save} loading={saving}>
              {saving ? 'Salvando...' : 'Salvar Alterações'}
            </Button>
          </CardFooter>
        </Card>
      )}
    </div>
  );
}

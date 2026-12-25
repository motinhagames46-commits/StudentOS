import { useEffect, useSyncExternalStore } from 'react';
import { appVersion } from '../lib/appVersion';
import { useToast } from './Toast';

/** O maior atraso de um setTimeout (24 dias): o aviso fica até a pessoa recarregar ou fechar. */
const UNTIL_CLOSED = 2 ** 31 - 1;

/** Aviso quando o servidor já corre uma versão nova: recarregar traz o código atual. */
export function NewVersionBanner() {
  const outdated = useSyncExternalStore(appVersion.subscribe, appVersion.outdated);
  const toast = useToast();
  useEffect(() => {
    if (!outdated) return;
    toast({
      message: 'Há uma versão nova do StudentOS.',
      action: { label: 'Recarregar', onClick: () => window.location.reload() },
      duration: UNTIL_CLOSED,
    });
  }, [outdated, toast]);
  return null;
}

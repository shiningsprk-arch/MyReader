import { create } from 'zustand';
import type { EnvConfigType } from '@/services/environment';
import type { CustomTTSService } from '@/types/customTTS';
import { useSettingsStore } from './settingsStore';

type ServiceInput = Omit<CustomTTSService, 'id' | 'addedAt' | 'updatedAt'>;

const replace = (list: CustomTTSService[], service: CustomTTSService) =>
  list.some((s) => s.id === service.id)
    ? list.map((s) => (s.id === service.id ? service : s))
    : [...list, service];

interface CustomTTSState {
  services: CustomTTSService[];
  loaded: boolean;

  addService(input: ServiceInput): CustomTTSService;
  updateService(id: string, patch: Partial<ServiceInput>): void;
  removeService(id: string): void;

  loadCustomTTSServices(envConfig: EnvConfigType): Promise<void>;
  saveCustomTTSServices(envConfig: EnvConfigType): Promise<void>;
}

export const useCustomTTSStore = create<CustomTTSState>((set, get) => ({
  services: [],
  loaded: false,

  addService: (input) => {
    const now = Date.now();
    const service: CustomTTSService = {
      ...input,
      id: crypto.randomUUID(),
      addedAt: now,
      updatedAt: now,
    };
    set((state) => ({ services: [...state.services, service] }));
    return service;
  },

  updateService: (id, patch) => {
    const old = get().services.find((s) => s.id === id);
    if (!old) return;
    const service = { ...old, ...patch, updatedAt: Date.now() };
    set((state) => ({ services: replace(state.services, service) }));
  },

  removeService: (id) => {
    set((state) => ({ services: state.services.filter((s) => s.id !== id) }));
  },

  loadCustomTTSServices: async () => {
    const { settings } = useSettingsStore.getState();
    set({ services: settings?.customTTSServices ?? [], loaded: true });
  },

  saveCustomTTSServices: async (envConfig) => {
    const { settings, setSettings, saveSettings } = useSettingsStore.getState();
    const next = { ...settings, customTTSServices: get().services };
    setSettings(next);
    await saveSettings(envConfig, next);
  },
}));

/** Hydrates the store from settings once; later changes flow through the store. */
export const ensureCustomTTSServicesLoaded = (envConfig: EnvConfigType): void => {
  if (!useCustomTTSStore.getState().loaded) {
    void useCustomTTSStore.getState().loadCustomTTSServices(envConfig);
  }
};

/** Services whose voices Read Aloud offers. */
export const getEnabledCustomTTSServices = (): CustomTTSService[] => {
  const { loaded, services } = useCustomTTSStore.getState();
  const list = loaded ? services : (useSettingsStore.getState().settings?.customTTSServices ?? []);
  return list.filter((s) => !s.disabled);
};

import { beforeEach, describe, expect, it, vi } from 'vitest';

const settingsState = {
  settings: {} as Record<string, unknown>,
  setSettings: vi.fn(),
  saveSettings: vi.fn().mockResolvedValue(undefined),
};

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => settingsState,
  },
}));

import {
  ensureCustomTTSServicesLoaded,
  getEnabledCustomTTSServices,
  useCustomTTSStore,
} from '@/store/customTTSStore';

describe('customTTSStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    settingsState.settings = {};
    useCustomTTSStore.setState({ services: [], loaded: false });
  });

  it('adds, updates and removes services, and persists them to settings', async () => {
    const store = useCustomTTSStore.getState();
    const added = store.addService({
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      model: 'tts-1',
    });
    expect(useCustomTTSStore.getState().services).toHaveLength(1);
    expect(added.id).toBeTruthy();

    useCustomTTSStore.getState().updateService(added.id, { model: 'gpt-4o-mini-tts' });
    expect(useCustomTTSStore.getState().services[0]!.model).toBe('gpt-4o-mini-tts');

    await useCustomTTSStore.getState().saveCustomTTSServices({} as never);
    expect(settingsState.saveSettings).toHaveBeenCalledWith(
      {},
      {
        customTTSServices: useCustomTTSStore.getState().services,
      },
    );

    useCustomTTSStore.getState().removeService(added.id);
    expect(useCustomTTSStore.getState().services).toHaveLength(0);
  });

  it('hydrates from settings once and hides disabled services from Read Aloud', async () => {
    settingsState.settings = {
      customTTSServices: [
        { id: 'a', name: 'A', baseUrl: 'http://a/v1', model: 'm', addedAt: 1, updatedAt: 1 },
        {
          id: 'b',
          name: 'B',
          baseUrl: 'http://b/v1',
          model: 'm',
          disabled: true,
          addedAt: 1,
          updatedAt: 1,
        },
      ],
    };
    ensureCustomTTSServicesLoaded({} as never);
    await Promise.resolve();
    expect(getEnabledCustomTTSServices().map((s) => s.id)).toEqual(['a']);
  });
});

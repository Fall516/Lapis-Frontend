export const APP_DEVICE_ID_STORAGE_KEY = 'pgy-device-id-v1';

export interface DeviceIdentityStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface DeviceIdentityEntropy {
  randomUUID?: () => string;
  getRandomValues?: (bytes: Uint8Array) => Uint8Array;
}

/** 纯本机随机身份；可注入存储/熵源，便于验证稳定性，不读取账号、硬件或接入密钥。 */
export function getAppDeviceId(
  storage?: DeviceIdentityStorage,
  entropy?: DeviceIdentityEntropy,
): string {
  try {
    const local = storage || (typeof localStorage !== 'undefined' ? localStorage : undefined);
    const random = entropy || (typeof crypto !== 'undefined' ? crypto : undefined);
    if (!local || !random) return '';
    const saved = (local.getItem(APP_DEVICE_ID_STORAGE_KEY) || '').trim();
    if (/^pgy-[a-f0-9-]{24,64}$/i.test(saved)) return saved;
    let id = '';
    if (typeof random.randomUUID === 'function') id = `pgy-${random.randomUUID()}`;
    else if (typeof random.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      random.getRandomValues(bytes);
      id = `pgy-${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}`;
    }
    if (id) local.setItem(APP_DEVICE_ID_STORAGE_KEY, id);
    return id;
  } catch { return ''; }
}

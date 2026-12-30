export type HrSensorStatus =
  | 'unsupported'
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error';

export interface ParsedHeartRatePacket {
  bpm: number;
  is16Bit: boolean;
  contactSupported: boolean;
  contactDetected?: boolean;
  energyExpendedKj?: number;
  rrMs: number[];
  rawHex: string;
  receivedAt: number;
}

export interface RrStats {
  count: number;
  meanMs: number;
  rmssdMs?: number;
  instantBpm?: number;
}

export interface HeartRateClientCallbacks {
  onStatus?: (status: HrSensorStatus, detail?: string) => void;
  onPacket?: (packet: ParsedHeartRatePacket) => void;
}

export interface HeartRateClient {
  connect(opts?: { acceptAllDevices?: boolean }): Promise<{ deviceName: string; deviceId: string }>;
  reconnectLast(preferredDeviceId?: string): Promise<{ deviceName: string; deviceId: string } | null>;
  disconnect(): void;
}

interface BleCharacteristicLike extends EventTarget {
  value?: DataView | null;
  startNotifications(): Promise<BleCharacteristicLike>;
  stopNotifications?(): Promise<BleCharacteristicLike>;
}

interface BleServiceLike {
  getCharacteristic(uuid: string | number): Promise<BleCharacteristicLike>;
}

interface BleServerLike {
  connected: boolean;
  connect(): Promise<BleServerLike>;
  disconnect(): void;
  getPrimaryService(uuid: string | number): Promise<BleServiceLike>;
}

interface BleDeviceLike extends EventTarget {
  id: string;
  name?: string;
  gatt?: BleServerLike;
}

interface BluetoothLike {
  requestDevice(options: {
    filters?: Array<{ services?: Array<string | number>; namePrefix?: string }>;
    acceptAllDevices?: boolean;
    optionalServices?: Array<string | number>;
  }): Promise<BleDeviceLike>;
  getDevices?: () => Promise<BleDeviceLike[]>;
}

function getBluetooth(): BluetoothLike | null {
  if (typeof navigator === 'undefined') return null;
  const bt = (navigator as Navigator & { bluetooth?: BluetoothLike }).bluetooth;
  if (!bt || typeof bt.requestDevice !== 'function') return null;
  return bt;
}

export function isWebBluetoothSupported(): boolean {
  return getBluetooth() !== null;
}

function dataViewToHex(dv: DataView): string {
  const parts: string[] = [];
  for (let i = 0; i < dv.byteLength; i++) {
    parts.push(dv.getUint8(i).toString(16).padStart(2, '0'));
  }
  return parts.join(' ');
}

/**
 * Pure parser for the standard Bluetooth GATT Heart Rate Measurement characteristic (0x2A37).
 * Handles truncated buffers gracefully without throwing.
 */
export function parseHeartRateMeasurement(
  dv: DataView,
  receivedAt: number = Date.now(),
): ParsedHeartRatePacket {
  const rawHex = dataViewToHex(dv);
  if (dv.byteLength < 2) {
    return {
      bpm: 0,
      is16Bit: false,
      contactSupported: false,
      rrMs: [],
      rawHex,
      receivedAt,
    };
  }

  const flags = dv.getUint8(0);
  const is16Bit = (flags & 0x01) !== 0;
  const contactSupported = (flags & 0x04) !== 0;
  const contactDetected = contactSupported ? (flags & 0x02) !== 0 : undefined;
  const hasEnergyExpended = (flags & 0x08) !== 0;
  const hasRrIntervals = (flags & 0x10) !== 0;

  let offset = 1;
  let bpm = 0;
  if (is16Bit) {
    if (offset + 2 <= dv.byteLength) {
      bpm = dv.getUint16(offset, true);
      offset += 2;
    } else {
      offset = dv.byteLength;
    }
  } else {
    bpm = dv.getUint8(offset);
    offset += 1;
  }

  let energyExpendedKj: number | undefined;
  if (hasEnergyExpended && offset + 2 <= dv.byteLength) {
    energyExpendedKj = dv.getUint16(offset, true);
    offset += 2;
  } else if (hasEnergyExpended) {
    offset = dv.byteLength;
  }

  const rrMs: number[] = [];
  if (hasRrIntervals) {
    while (offset + 2 <= dv.byteLength) {
      const rawRr = dv.getUint16(offset, true);
      const ms = Math.round(((rawRr / 1024) * 1000) * 10) / 10;
      rrMs.push(ms);
      offset += 2;
    }
  }

  return {
    bpm,
    is16Bit,
    contactSupported,
    contactDetected,
    energyExpendedKj,
    rrMs,
    rawHex,
    receivedAt,
  };
}

/**
 * Pure descriptive summary of recent RR intervals (in milliseconds).
 */
export function summarizeRrIntervals(rrMs: readonly number[]): RrStats {
  const valid = rrMs.filter((v) => Number.isFinite(v) && v > 0);
  if (valid.length === 0) {
    return { count: 0, meanMs: 0 };
  }
  const sum = valid.reduce((acc, v) => acc + v, 0);
  const meanMs = Math.round((sum / valid.length) * 10) / 10;
  const last = valid[valid.length - 1];
  const instantBpm = Math.round(60_000 / last);

  let rmssdMs: number | undefined;
  if (valid.length >= 2) {
    let sqSum = 0;
    for (let i = 1; i < valid.length; i++) {
      const diff = valid[i] - valid[i - 1];
      sqSum += diff * diff;
    }
    rmssdMs = Math.round(Math.sqrt(sqSum / (valid.length - 1)) * 10) / 10;
  }

  return { count: valid.length, meanMs, rmssdMs, instantBpm };
}

export function createHeartRateClient(callbacks: HeartRateClientCallbacks = {}): HeartRateClient {
  let device: BleDeviceLike | null = null;
  let characteristic: BleCharacteristicLike | null = null;
  let manualDisconnect = false;

  const onCharacteristicValueChanged = (event: Event) => {
    const target = event.target as BleCharacteristicLike | null;
    const value = target?.value;
    if (!value) return;
    callbacks.onPacket?.(parseHeartRateMeasurement(value, Date.now()));
  };

  const onDisconnected = () => {
    characteristic?.removeEventListener('characteristicvaluechanged', onCharacteristicValueChanged);
    characteristic = null;
    if (manualDisconnect) {
      callbacks.onStatus?.('idle');
    } else {
      callbacks.onStatus?.('disconnected', 'GATT connection dropped');
    }
  };

  function cleanupListeners() {
    if (characteristic) {
      characteristic.removeEventListener('characteristicvaluechanged', onCharacteristicValueChanged);
      void characteristic.stopNotifications?.().catch(() => {});
      characteristic = null;
    }
    if (device) {
      device.removeEventListener('gattserverdisconnected', onDisconnected);
    }
  }

  async function attachDevice(chosen: BleDeviceLike): Promise<{ deviceName: string; deviceId: string }> {
    device = chosen;
    chosen.addEventListener('gattserverdisconnected', onDisconnected);

    if (!chosen.gatt) {
      throw new Error('Selected device does not expose a GATT server.');
    }

    const server = await chosen.gatt.connect();
    const service = await server.getPrimaryService('heart_rate');
    const char = await service.getCharacteristic('heart_rate_measurement');
    characteristic = char;
    char.addEventListener('characteristicvaluechanged', onCharacteristicValueChanged);
    await char.startNotifications();

    const deviceName = chosen.name?.trim() || 'Unnamed BLE Heart Rate Sensor';
    callbacks.onStatus?.('connected', deviceName);
    return { deviceName, deviceId: chosen.id };
  }

  return {
    async connect(opts?: { acceptAllDevices?: boolean }) {
      const bt = getBluetooth();
      if (!bt) {
        callbacks.onStatus?.('unsupported', 'Web Bluetooth is not available in this browser.');
        throw new Error('Web Bluetooth is not supported in this browser.');
      }

      manualDisconnect = false;
      cleanupListeners();
      callbacks.onStatus?.('connecting');

      try {
        const chosen = opts?.acceptAllDevices
          ? await bt.requestDevice({
              acceptAllDevices: true,
              optionalServices: ['heart_rate'],
            })
          : await bt.requestDevice({
              filters: [{ services: ['heart_rate'] }],
            });

        return await attachDevice(chosen);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to connect to BLE sensor.';
        const cancelled = err instanceof DOMException && err.name === 'NotFoundError';
        callbacks.onStatus?.(cancelled ? 'idle' : 'error', cancelled ? undefined : message);
        throw err;
      }
    },

    async reconnectLast(preferredDeviceId?: string) {
      const bt = getBluetooth();
      if (!bt || typeof bt.getDevices !== 'function') return null;

      manualDisconnect = false;
      cleanupListeners();
      try {
        const devices = await bt.getDevices();
        if (!Array.isArray(devices) || devices.length === 0) return null;
        const target =
          (preferredDeviceId ? devices.find((d) => d.id === preferredDeviceId) : undefined) ??
          devices[0];
        if (!target) return null;
        callbacks.onStatus?.('connecting');
        return await attachDevice(target);
      } catch {
        cleanupListeners();
        callbacks.onStatus?.('idle');
        return null;
      }
    },

    disconnect() {
      manualDisconnect = true;
      cleanupListeners();
      if (device?.gatt?.connected) {
        device.gatt.disconnect();
      }
      device = null;
      callbacks.onStatus?.('idle');
    },
  };
}

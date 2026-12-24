export interface ClientDeviceMetadata {
  deviceType: 'Laptop / Desktop' | 'HP (Mobile)' | 'Tablet';
  deviceBrand: string;
  deviceModel: string;
  osName: string;
  browserName: string;
  screenSize: string;
  timezone: string;
  language: string;
}

interface NavigatorUADataBrand {
  brand: string;
  version: string;
}

interface NavigatorUADataLike {
  mobile?: boolean;
  platform?: string;
  brands?: NavigatorUADataBrand[];
  getHighEntropyValues?: (hints: string[]) => Promise<{
    model?: string;
    platform?: string;
    platformVersion?: string;
  }>;
}

function detectBrowserFromUA(ua: string): string {
  if (/Edg\//i.test(ua)) return 'Microsoft Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
  if (/Firefox\/|FxiOS/i.test(ua)) return 'Firefox';
  if (/CriOS|Chrome\//i.test(ua)) return 'Google Chrome';
  if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) return 'Safari';
  return 'Browser';
}

function detectOsFromUA(ua: string, platformHint?: string): string {
  const p = (platformHint || '').toLowerCase();
  if (p.includes('android') || /Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS / iPadOS';
  if (p.includes('mac') || /Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  if (p.includes('win') || /Windows NT/i.test(ua)) return 'Windows';
  if (p.includes('chrome os') || /CrOS/i.test(ua)) return 'ChromeOS';
  if (p.includes('linux') || /Linux/i.test(ua)) return 'Linux';
  return 'Lainnya';
}

function detectDeviceType(ua: string, uaMobile?: boolean): 'Laptop / Desktop' | 'HP (Mobile)' | 'Tablet' {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) {
    return 'Tablet';
  }
  if (uaMobile || /Mobile|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) {
    return 'HP (Mobile)';
  }
  return 'Laptop / Desktop';
}

function detectBrandAndModel(
  ua: string,
  deviceType: 'Laptop / Desktop' | 'HP (Mobile)' | 'Tablet',
  osName: string,
  highEntropyModel?: string
): { brand: string; model: string } {
  const model = (highEntropyModel || '').trim();
  const combined = `${ua} ${model}`;

  if (/iPhone/i.test(combined)) return { brand: 'Apple', model: model || 'iPhone' };
  if (/iPad/i.test(combined)) return { brand: 'Apple', model: model || 'iPad' };
  if (/Macintosh|Mac OS X/i.test(combined)) return { brand: 'Apple', model: model || 'MacBook / Mac' };
  if (/SM-[A-Z0-9]+|Samsung|Galaxy/i.test(combined)) {
    const match = combined.match(/SM-[A-Z0-9]+/i);
    return { brand: 'Samsung', model: model || match?.[0] || 'Galaxy' };
  }
  if (/Redmi|POCO|Xiaomi|Mi \d|22\d{5}|23\d{5}|24\d{5}/i.test(combined)) {
    return { brand: 'Xiaomi / Redmi', model: model || 'Xiaomi Device' };
  }
  if (/CPH\d+|OPPO/i.test(combined)) return { brand: 'OPPO', model: model || 'OPPO Device' };
  if (/V\d{4}|vivo/i.test(combined)) return { brand: 'vivo', model: model || 'vivo Device' };
  if (/RMX\d+|realme/i.test(combined)) return { brand: 'realme', model: model || 'realme Device' };
  if (/Pixel/i.test(combined)) return { brand: 'Google', model: model || 'Pixel' };
  if (/HUAWEI|HONOR|ELE-|VOG-/i.test(combined)) return { brand: 'Huawei / HONOR', model: model || 'Huawei Device' };
  if (/ASUS|ROG|ZenFone/i.test(combined)) return { brand: 'ASUS', model: model || 'ASUS Device' };
  if (/Lenovo|ThinkPad/i.test(combined)) return { brand: 'Lenovo', model: model || 'Lenovo Device' };
  if (/Infinix|TECNO|itel/i.test(combined)) return { brand: 'Transsion (Infinix/TECNO)', model: model || 'Android Phone' };

  if (deviceType === 'Laptop / Desktop') {
    if (osName === 'Windows') return { brand: 'Windows PC / Laptop', model: model || 'Desktop / Laptop' };
    if (osName === 'ChromeOS') return { brand: 'Chromebook', model: model || 'ChromeOS' };
    if (osName === 'Linux') return { brand: 'Linux PC / Laptop', model: model || 'Desktop / Laptop' };
  }
  return {
    brand: osName === 'Android' ? 'Android Device' : 'Perangkat Umum',
    model: model || deviceType,
  };
}

/**
 * Collects standard, non-covert browser/device diagnostics for visitor access logs.
 * Never requests GPS geolocation silently—geolocation is handled separately via explicit opt-in.
 */
export async function collectClientDeviceMetadata(): Promise<ClientDeviceMetadata> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const uaData =
    typeof navigator !== 'undefined'
      ? ((navigator as Navigator & { userAgentData?: NavigatorUADataLike }).userAgentData ?? null)
      : null;

  let highEntropyModel = '';
  let platformHint = uaData?.platform || '';
  if (uaData?.getHighEntropyValues) {
    try {
      const vals = await uaData.getHighEntropyValues(['model', 'platform']);
      highEntropyModel = vals.model || '';
      if (vals.platform) platformHint = vals.platform;
    } catch {
      // Ignore browser restriction
    }
  }

  const deviceType = detectDeviceType(ua, uaData?.mobile);
  const osName = detectOsFromUA(ua, platformHint);
  const browserName = detectBrowserFromUA(ua);
  const { brand, model } = detectBrandAndModel(ua, deviceType, osName, highEntropyModel);

  const screenSize =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}×${window.screen.height}`
      : '';
  let timezone = 'Asia/Jakarta';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
  } catch {
    timezone = 'Asia/Jakarta';
  }
  const language = typeof navigator !== 'undefined' ? navigator.language || 'id-ID' : 'id-ID';

  return {
    deviceType,
    deviceBrand: brand,
    deviceModel: model,
    osName,
    browserName,
    screenSize,
    timezone,
    language,
  };
}

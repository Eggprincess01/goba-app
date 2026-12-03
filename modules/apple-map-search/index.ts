import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface AppleMapSearchResult {
  id: string;
  name: string;
  address: string;
  city: string;
  district: string;
  lat: number;
  lon: number;
  phone?: string;
  category?: string;
}

interface NativeAppleMapSearchModule {
  searchPlaces(query: string, lat: number, lon: number): Promise<AppleMapSearchResult[]>;
}

const nativeModule =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<NativeAppleMapSearchModule>('AppleMapSearch')
    : null;

export async function searchAppleMapsNative(
  query: string,
  lat: number,
  lon: number
): Promise<AppleMapSearchResult[]> {
  if (!nativeModule || !query.trim()) return [];
  try {
    const res = await nativeModule.searchPlaces(query.trim(), lat, lon);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

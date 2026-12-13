import React from 'react';
import { Platform, ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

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

export interface AppleDirectionsStep {
  instructions: string;
  distanceMeters: number;
  coordinate: [number, number];
}

export interface AppleDirectionsRoute {
  name: string;
  distanceKm: number;
  durationSec: number;
  coordinates: [number, number][];
  steps: AppleDirectionsStep[];
}

interface NativeAppleMapSearchModule {
  searchPlaces(query: string, lat: number, lon: number): Promise<AppleMapSearchResult[]>;
  findNearbyPoi(lat: number, lon: number, radiusM: number): Promise<AppleMapSearchResult | null>;
  calculateDirections(
    originLat: number,
    originLon: number,
    destLat: number,
    destLon: number,
    avoidTolls: boolean,
    avoidHighways: boolean
  ): Promise<{ routes: AppleDirectionsRoute[] } | null>;
  openInAppleMaps(destLat: number, destLon: number, destName: string): Promise<boolean>;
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

export async function findNearbyApplePoiNative(
  lat: number,
  lon: number,
  radiusM: number = 45
): Promise<AppleMapSearchResult | null> {
  if (!nativeModule?.findNearbyPoi) return null;
  try {
    return (await nativeModule.findNearbyPoi(lat, lon, radiusM)) ?? null;
  } catch {
    return null;
  }
}

export async function calculateAppleDirectionsNative(params: {
  originLat: number;
  originLon: number;
  destLat: number;
  destLon: number;
  avoidTolls?: boolean;
  avoidHighways?: boolean;
}): Promise<AppleDirectionsRoute[]> {
  if (!nativeModule?.calculateDirections) return [];
  try {
    const res = await nativeModule.calculateDirections(
      params.originLat,
      params.originLon,
      params.destLat,
      params.destLon,
      Boolean(params.avoidTolls),
      Boolean(params.avoidHighways)
    );
    return Array.isArray(res?.routes) ? res.routes : [];
  } catch {
    return [];
  }
}

export async function openInAppleMapsNative(
  destLat: number,
  destLon: number,
  destName: string
): Promise<boolean> {
  if (!nativeModule?.openInAppleMaps) return false;
  try {
    return Boolean(await nativeModule.openInAppleMaps(destLat, destLon, destName));
  } catch {
    return false;
  }
}

export interface NativeLiquidTabItem {
  key: string;
  title: string;
  sfSymbol: string;
  selectedSfSymbol?: string;
}

export interface NativeLiquidTabBarProps extends ViewProps {
  items: NativeLiquidTabItem[];
  selectedIndex: number;
  onTabSelect?: (event: { nativeEvent: { index: number; key: string } }) => void;
}

const NativeLiquidTabBarInner =
  Platform.OS === 'ios'
    ? (requireNativeViewManager('AppleMapSearch') as React.ComponentType<NativeLiquidTabBarProps>)
    : null;

export function NativeLiquidTabBar(props: NativeLiquidTabBarProps) {
  if (!NativeLiquidTabBarInner) return null;
  return React.createElement(NativeLiquidTabBarInner, props);
}

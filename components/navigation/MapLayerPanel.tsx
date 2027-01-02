import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LiquidGlassSurface } from '../LiquidGlassSurface';

/**
 * 高德式圖層面板：把「換底圖」與「疊加資訊」分開（學模式，不抄素材）。
 * - 底圖：標準／衛星／混合（react-native-maps mapType）
 * - 疊加開關：即時路況（原生 showsTraffic）、紅綠燈、測速照相、公車／捷運站牌、
 *   YouBike 站點、社群回報。開關只控制標記顯示，不影響導航核心資料與語音預警。
 */

export type GobaMapType = 'standard' | 'satellite' | 'hybrid';

export interface MapLayerState {
  mapType: GobaMapType;
  showTraffic: boolean;
  showTrafficSignals: boolean;
  showSpeedCameras: boolean;
  showTransitStops: boolean;
  showYouBike: boolean;
  showCommunityReports: boolean;
}

export const DEFAULT_MAP_LAYERS: MapLayerState = {
  mapType: 'standard',
  showTraffic: true,
  showTrafficSignals: true,
  showSpeedCameras: true,
  showTransitStops: true,
  showYouBike: true,
  showCommunityReports: true,
};

interface MapLayerPanelProps {
  layers: MapLayerState;
  isNight: boolean;
  onChange: (next: MapLayerState) => void;
  onClose: () => void;
}

const BASE_MAP_OPTIONS: { id: GobaMapType; label: string; icon: string; desc: string }[] = [
  { id: 'standard', label: '標準地圖', icon: 'map-outline', desc: '路名與地標最清楚' },
  { id: 'satellite', label: '衛星影像', icon: 'globe-outline', desc: '空拍影像（非即時）' },
  { id: 'hybrid', label: '混合地圖', icon: 'layers-outline', desc: '衛星影像＋路名標籤' },
];

const OVERLAY_OPTIONS: {
  key: keyof Omit<MapLayerState, 'mapType'>;
  label: string;
  icon: string;
  desc: string;
}[] = [
  { key: 'showTraffic', label: '即時路況', icon: 'pulse-outline', desc: '底圖供應商路況染色' },
  { key: 'showTrafficSignals', label: '紅綠燈', icon: 'traffic-light-outline', desc: '路口號誌位置' },
  { key: 'showSpeedCameras', label: '測速照相', icon: 'camera-outline', desc: '固定／區間／科技執法點位' },
  { key: 'showTransitStops', label: '公車／捷運站牌', icon: 'bus-outline', desc: '站牌與即時到站' },
  { key: 'showYouBike', label: 'YouBike 站點', icon: 'bicycle-outline', desc: '可借／可還即時數量' },
  { key: 'showCommunityReports', label: '社群回報', icon: 'megaphone-outline', desc: '事故／施工／塞車回報' },
];

export const MapLayerPanel: React.FC<MapLayerPanelProps> = ({
  layers,
  isNight,
  onChange,
  onClose,
}) => {
  const titleColor = isNight ? '#F8FAFC' : '#151A20';
  const subColor = isNight ? '#94A3B8' : '#68707A';

  return (
    <LiquidGlassSurface
      variant={isNight ? 'dark' : 'light'}
      borderRadius={24}
      contentStyle={{ padding: 16, gap: 12 }}
    >
      <View style={s.headerRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Ionicons name="layers" size={17} color="#E86A17" />
          <Text style={[s.title, { color: titleColor }]}>地圖圖層</Text>
        </View>
        <TouchableOpacity onPress={onClose} accessibilityLabel="關閉圖層面板" hitSlop={8}>
          <Ionicons name="close-circle" size={22} color={subColor} />
        </TouchableOpacity>
      </View>

      <Text style={[s.sectionLabel, { color: subColor }]}>底圖類型</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {BASE_MAP_OPTIONS.map((opt) => {
          const selected = layers.mapType === opt.id;
          return (
            <TouchableOpacity
              key={opt.id}
              activeOpacity={0.85}
              onPress={() => onChange({ ...layers, mapType: opt.id })}
              style={[
                s.baseMapCard,
                {
                  borderColor: selected ? '#E86A17' : isNight ? 'rgba(255,255,255,0.14)' : '#E4DCCB',
                  backgroundColor: selected
                    ? 'rgba(232,106,23,0.12)'
                    : isNight
                    ? 'rgba(255,255,255,0.05)'
                    : 'rgba(255,240,246,0.7)',
                },
              ]}
            >
              <Ionicons name={opt.icon as any} size={20} color={selected ? '#C7530A' : subColor} />
              <Text style={[s.baseMapLabel, { color: selected ? '#C7530A' : titleColor }]}>
                {opt.label}
              </Text>
              <Text style={[s.baseMapDesc, { color: subColor }]}>{opt.desc}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[s.sectionLabel, { color: subColor }]}>疊加資訊</Text>
      <View style={{ gap: 4 }}>
        {OVERLAY_OPTIONS.map((opt) => {
          const enabled = layers[opt.key];
          return (
            <TouchableOpacity
              key={opt.key}
              activeOpacity={0.8}
              onPress={() => onChange({ ...layers, [opt.key]: !enabled })}
              style={s.overlayRow}
              accessibilityRole="switch"
              accessibilityState={{ checked: enabled }}
              accessibilityLabel={opt.label}
            >
              <View
                style={[
                  s.overlayIconBox,
                  { backgroundColor: enabled ? 'rgba(232,106,23,0.14)' : isNight ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)' },
                ]}
              >
                <Ionicons name={opt.icon as any} size={16} color={enabled ? '#C7530A' : subColor} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.overlayLabel, { color: titleColor }]}>{opt.label}</Text>
                <Text style={[s.overlayDesc, { color: subColor }]}>{opt.desc}</Text>
              </View>
              <View
                style={[
                  s.switchTrack,
                  { backgroundColor: enabled ? '#E86A17' : isNight ? 'rgba(255,255,255,0.18)' : '#E2E8F0' },
                ]}
              >
                <View style={[s.switchThumb, { alignSelf: enabled ? 'flex-end' : 'flex-start' }]} />
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[s.footnote, { color: subColor }]}>
        路況與衛星影像由底圖供應商提供（iOS 為 Apple Maps、Android 為 Google Maps），覆蓋範圍以供應商為準。
      </Text>
    </LiquidGlassSurface>
  );
};

const s = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { fontSize: 16, fontWeight: '900' },
  sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  baseMapCard: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 3,
  },
  baseMapLabel: { fontSize: 13, fontWeight: '800' },
  baseMapDesc: { fontSize: 10, fontWeight: '600', textAlign: 'center' },
  overlayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  overlayIconBox: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayLabel: { fontSize: 14, fontWeight: '800' },
  overlayDesc: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  switchTrack: {
    width: 46,
    height: 27,
    borderRadius: 14,
    padding: 3,
    justifyContent: 'center',
  },
  switchThumb: {
    width: 21,
    height: 21,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 2,
  },
  footnote: { fontSize: 10, fontWeight: '600', lineHeight: 14 },
});
